// Automatic contact: the Rolodex rows made when a finished time entry,
// completed task or confirmed block names someone (see src/lib/person-names.ts
// for the matching rules and src/lib/people-linking.ts for the orchestrator).
//
// Storage, no new tables:
// - RolodexInteraction with sourceTool "auto" and sourceRecordId = local day
//   key. One row per person per day; later sources append to its body.
// - A "rolodex.auto_linked" event per source record remembers who it linked,
//   so the same source never links the same person twice, even after the
//   person removed the row.
// Rows written by hand (or by @mentions) are never touched here.

import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { listEventsForRefs, recordEvent } from "@/lib/services/events";
import { dismissMention, listPersons, listUnresolvedMentions } from "@/lib/services/rolodex";
import { loadCircle } from "@/lib/services/rolodex-circle";
import {
  AUTO_LINKED_EVENT,
  AUTO_LINK_REMOVED_EVENT,
  AUTO_SOURCE_TOOL,
  appendAutoBody,
  autoBodyLine,
  MENTION_NAME_DISMISSED_EVENT,
  groupMentionsByName,
  autoLinkedInteractionIds,
  linkedPairsFromEvents,
  localDayKey,
  type MentionGroup,
  type NameCandidate,
} from "@/lib/person-names";

/** Everyone who can be named: people and pets (not orgs or groups). */
export async function loadNameCandidates(userId: string): Promise<NameCandidate[]> {
  requireCan(userId, "rolodex", "read");
  const [people, circle] = await Promise.all([listPersons(userId), loadCircle(userId)]);
  return people
    .filter((person) => person.contactKind === "person" || person.contactKind === "pet")
    .map((person) => ({
      id: person.id,
      displayName: person.displayName,
      firstName: person.firstName,
      lastName: person.lastName,
      aliases: person.aliases,
      hasHistory: !!person.lastInteractionAt,
      close: circle.has(person.id),
    }));
}

/** "personId|time:abc" pairs already linked from these sources. */
export async function linkedPairsForSources(userId: string, sourceKeys: string[]): Promise<Set<string>> {
  requireCan(userId, "rolodex", "read");
  if (sourceKeys.length === 0) return new Set();
  const pairs = new Set<string>();
  // listEventsForRefs reads at most 2000 rows a call; keep batches small.
  for (let i = 0; i < sourceKeys.length; i += 200) {
    const events = await listEventsForRefs(userId, AUTO_LINKED_EVENT, sourceKeys.slice(i, i + 200));
    const lost = await lostAutoRows(userId, events);
    for (const pair of linkedPairsFromEvents(events, lost)) pairs.add(pair);
  }
  return pairs;
}

/**
 * Contact rows these auto-link events wrote that are gone without you
 * removing them. Empty on failure (then nothing is linked twice).
 */
async function lostAutoRows(
  userId: string,
  events: Array<{ refId: string | null; meta: unknown }>,
): Promise<Set<string>> {
  const ids = autoLinkedInteractionIds(events);
  if (ids.length === 0) return new Set();
  try {
    const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT "id" FROM "RolodexInteraction" WHERE "userId" = $1 AND "id" = ANY($2::text[])`,
      userId,
      ids,
    );
    const present = new Set(existing.map((row) => row.id));
    const missing = ids.filter((id) => !present.has(id));
    if (missing.length === 0) return new Set();
    const personIds = new Set<string>();
    for (const event of events) {
      const people = (event.meta as { people?: Array<{ personId?: string }> } | null)?.people ?? [];
      for (const p of people) if (typeof p?.personId === "string") personIds.add(p.personId);
    }
    const removals = await listEventsForRefs(userId, AUTO_LINK_REMOVED_EVENT, [...personIds]);
    const removed = new Set(
      removals
        .map((event) => (event.meta as { interactionId?: unknown } | null)?.interactionId)
        .filter((id): id is string => typeof id === "string"),
    );
    return new Set(missing.filter((id) => !removed.has(id)));
  } catch (error) {
    console.error("[rolodex-autolink] lostAutoRows failed", error);
    return new Set();
  }
}

/** True when any interaction for this person already came from one of these records. */
export async function hasInteractionFromSources(
  userId: string,
  personId: string,
  sources: Array<{ tool: string; id: string }>,
): Promise<boolean> {
  requireCan(userId, "rolodex", "read");
  if (sources.length === 0) return false;
  const tools = sources.map((s) => s.tool);
  const ids = sources.map((s) => s.id);
  const rows = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT 1 AS n FROM "RolodexInteraction" i
     JOIN unnest($3::text[], $4::text[]) AS s(tool, rid)
       ON i."sourceTool" = s.tool AND i."sourceRecordId" = s.rid
     WHERE i."userId" = $1 AND i."personId" = $2
     LIMIT 1`,
    userId,
    personId,
    tools,
    ids,
  );
  return rows.length > 0;
}

/** How many @mentions were already recorded for a source record. */
export async function countMentionsForSource(userId: string, sourceTool: string, sourceRecordId: string): Promise<number> {
  requireCan(userId, "rolodex", "read");
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ n: bigint | number }>>(
      `SELECT COUNT(*) AS n FROM "RolodexMention"
       WHERE "userId" = $1 AND "sourceTool" = $2 AND "sourceRecordId" = $3`,
      userId,
      sourceTool,
      sourceRecordId,
    );
    return Number(rows[0]?.n ?? 0);
  } catch (error) {
    console.error("[rolodex-autolink] countMentionsForSource failed", error);
    return 0;
  }
}

type AutoRow = { id: string; body: string | null; occurredAt: Date };

/**
 * Log that you were in touch with someone on the day `occurredAt` falls on.
 * Appends to that day's automatic row when there is one. Records no
 * per-row event (the caller records one auto-link event per source).
 */
export async function logAutomaticContact(
  userId: string,
  input: { personId: string; title: string; occurredAt: Date },
): Promise<{ interactionId: string; created: boolean }> {
  requireCan(userId, "rolodex", "write");
  const dayKey = localDayKey(input.occurredAt);
  const title = input.title.trim().slice(0, 300) || "Together";
  const existing = await prisma.$queryRawUnsafe<AutoRow[]>(
    `SELECT "id", "body", "occurredAt" FROM "RolodexInteraction"
     WHERE "userId" = $1 AND "personId" = $2 AND "sourceTool" = $3 AND "sourceRecordId" = $4
     LIMIT 1`,
    userId,
    input.personId,
    AUTO_SOURCE_TOOL,
    dayKey,
  );
  const row = existing[0];
  if (row) {
    const body = appendAutoBody(row.body, title);
    const occurredAt = input.occurredAt < new Date(row.occurredAt) ? input.occurredAt : new Date(row.occurredAt);
    await prisma.$executeRawUnsafe(
      `UPDATE "RolodexInteraction" SET "body" = $1, "occurredAt" = $2::timestamptz
       WHERE "id" = $3 AND "userId" = $4 AND "sourceTool" = $5`,
      body,
      occurredAt.toISOString(),
      row.id,
      userId,
      AUTO_SOURCE_TOOL,
    );
    return { interactionId: row.id, created: false };
  }
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "RolodexInteraction" (
       "id", "userId", "personId", "sourceTool", "sourceRecordId",
       "occurredAt", "title", "body", "followUpNeeded", "followUpDate", "createdAt"
     ) VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7,$8,false,NULL,NOW())`,
    id,
    userId,
    input.personId,
    AUTO_SOURCE_TOOL,
    dayKey,
    input.occurredAt.toISOString(),
    title,
    autoBodyLine(title),
  );
  return { interactionId: id, created: true };
}

/** Remember who one source record linked, so it never links them again. */
export async function recordAutoLinked(
  userId: string,
  sourceKey: string,
  meta: { title: string; people: Array<{ personId: string; name: string; interactionId: string }> },
): Promise<void> {
  requireCan(userId, "rolodex", "write");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: AUTO_LINKED_EVENT,
    refId: sourceKey,
    meta: { title: meta.title.slice(0, 200), people: meta.people },
  });
}

/**
 * Remove an automatic row (one tap on the person page). Refuses anything a
 * person wrote. The sources it came from stay remembered, so they are not
 * linked again.
 */
export async function removeAutomaticInteraction(
  userId: string,
  interactionId: string,
): Promise<{ personId: string } | null> {
  requireCan(userId, "rolodex", "write");
  const rows = await prisma.$queryRawUnsafe<Array<{ personId: string; sourceRecordId: string | null; title: string }>>(
    `SELECT "personId", "sourceRecordId", "title" FROM "RolodexInteraction"
     WHERE "id" = $1 AND "userId" = $2 AND "sourceTool" = $3 LIMIT 1`,
    interactionId,
    userId,
    AUTO_SOURCE_TOOL,
  );
  const row = rows[0];
  if (!row) return null;
  await prisma.$executeRawUnsafe(
    `DELETE FROM "RolodexInteraction" WHERE "id" = $1 AND "userId" = $2 AND "sourceTool" = $3`,
    interactionId,
    userId,
    AUTO_SOURCE_TOOL,
  );
  await recordEvent({
    userId,
    tool: "rolodex",
    type: AUTO_LINK_REMOVED_EVENT,
    refId: row.personId,
    meta: { interactionId, day: row.sourceRecordId, title: row.title },
  });
  return { personId: row.personId };
}

/** Names of people logged automatically on one local day. Empty on failure. */
export async function listAutoContactNames(userId: string, dayKey: string): Promise<string[]> {
  requireCan(userId, "rolodex", "read");
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ displayName: string; firstName: string | null }>>(
      `SELECT p."displayName", p."firstName" FROM "RolodexInteraction" i
       JOIN "RolodexPerson" p ON p."id" = i."personId"
       WHERE i."userId" = $1 AND i."sourceTool" = $2 AND i."sourceRecordId" = $3
       ORDER BY i."occurredAt" ASC`,
      userId,
      AUTO_SOURCE_TOOL,
      dayKey,
    );
    return rows.map((row) => row.firstName?.trim() || row.displayName);
  } catch (error) {
    console.error("[rolodex-autolink] listAutoContactNames failed", error);
    return [];
  }
}

export type PeopleCardExtras = {
  /** The most mentioned name nobody resolved yet ("Kareem came up 3 times"). */
  topMention: MentionGroup | null;
  /** First names logged automatically today. */
  todayNames: string[];
};

/** The two quiet extras on the hub's People card. Empty on failure. */
export async function loadPeopleCardExtras(userId: string, now: Date): Promise<PeopleCardExtras> {
  requireCan(userId, "rolodex", "read");
  try {
    const [mentions, todayNames] = await Promise.all([
      listUnresolvedMentions(userId),
      listAutoContactNames(userId, localDayKey(now)),
    ]);
    return { topMention: groupMentionsByName(mentions)[0] ?? null, todayNames };
  } catch (error) {
    console.error("[rolodex-autolink] loadPeopleCardExtras failed", error);
    return { topMention: null, todayNames: [] };
  }
}

/** "Not a person": dismiss every unresolved mention of this name. */
export async function dismissMentionName(userId: string, name: string): Promise<number> {
  requireCan(userId, "rolodex", "write");
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  const group = groupMentionsByName(await listUnresolvedMentions(userId)).find((g) => g.key === key);
  if (!group) return 0;
  for (const id of group.mentionIds) await dismissMention(userId, id);
  await recordEvent({
    userId,
    tool: "rolodex",
    type: MENTION_NAME_DISMISSED_EVENT,
    refId: key,
    meta: { name: group.name, count: group.mentionIds.length },
  });
  return group.mentionIds.length;
}

/** The unresolved mentions of one name (any case). */
export async function unresolvedMentionGroup(userId: string, name: string): Promise<MentionGroup | null> {
  requireCan(userId, "rolodex", "read");
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return groupMentionsByName(await listUnresolvedMentions(userId)).find((g) => g.key === key) ?? null;
}
