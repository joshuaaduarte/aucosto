// Hiding cards and merging two cards of the same person, both undoable.
// A merge moves history rows (contact, mentions, time together, insights,
// relations, the Work link) to the card that stays and fills its blanks. The
// other card is kept but hidden, and the event holds what moved and what the
// fields were, so Undo can put it all back. The event is written before
// anything moves: if a step fails, Undo still works.
//
// This touches people columns in tables other tools own (TimeEntryPerson,
// CapturedInsightPerson, WorkPerson) because the move has to be one
// transaction; it never reads or changes anything else there.

import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { findLatestEvent, recordEvent } from "@/lib/services/events";
import { getPerson, updatePerson, type CreatePersonInput, type RolodexPersonDetail } from "@/lib/services/rolodex";
import { loadCleanupState } from "@/lib/services/rolodex-hidden";
import { loadCircle, setInCircle } from "@/lib/services/rolodex-circle";
import { loadKeepInTouch, setKeepInTouch } from "@/lib/services/rolodex-reminders";
import { listGifts } from "@/lib/services/rolodex-gifts";
import { normalizeName } from "@/lib/phone-sync";
import {
  CLEANUP_SKIPPED_EVENT,
  HIDDEN_EVENT,
  MERGED_EVENT,
  MERGE_UNDONE_EVENT,
  fieldsToRestore,
  mergedFields,
  type MergeFields,
  type MergeRecord,
} from "@/lib/rolodex-cleanup";

/** Hide a card everywhere, or show it again. */
export async function setPersonHidden(userId: string, personId: string, hidden: boolean): Promise<void> {
  requireCan(userId, "rolodex", "write");
  const person = await getPerson(userId, personId);
  if (!person) throw new Error("That person isn't in your Rolodex.");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: HIDDEN_EVENT,
    refId: personId,
    meta: { hidden, personName: person.displayName.slice(0, 120) },
  });
}

/** Suggestions left unticked: not offered again. */
export async function skipCleanupSuggestions(userId: string, keys: string[]): Promise<void> {
  requireCan(userId, "rolodex", "write");
  if (keys.length === 0) return;
  await recordEvent({ userId, tool: "rolodex", type: CLEANUP_SKIPPED_EVENT, meta: { keys } });
}

/** column to repoint, per table; `clash` = rows the kept card already has. */
const MOVES: Array<{ name: string; table: string; column: string; clash: string }> = [
  { name: "interactions", table: "RolodexInteraction", column: "personId", clash: "" },
  { name: "mentions", table: "RolodexMention", column: "personId", clash: "" },
  {
    name: "timeEntries",
    table: "TimeEntryPerson",
    column: "personId",
    clash: `AND NOT EXISTS (SELECT 1 FROM "TimeEntryPerson" k WHERE k."personId" = $3 AND k."timeEntryId" = t."timeEntryId")`,
  },
  {
    name: "insights",
    table: "CapturedInsightPerson",
    column: "personId",
    clash: `AND NOT EXISTS (SELECT 1 FROM "CapturedInsightPerson" k WHERE k."personId" = $3 AND k."insightId" = t."insightId")`,
  },
  { name: "relationsFrom", table: "RolodexRelation", column: "fromEntityId", clash: `AND t."toEntityId" <> $3` },
  { name: "relationsTo", table: "RolodexRelation", column: "toEntityId", clash: `AND t."fromEntityId" <> $3` },
  { name: "work", table: "WorkPerson", column: "rolodexPersonId", clash: "" },
];

function repoint(userId: string, moved: Record<string, string[]>, from: string, to: string) {
  return MOVES.filter((move) => moved[move.name]?.length).map((move) =>
    prisma.$executeRawUnsafe(
      `UPDATE "${move.table}" SET "${move.column}" = $1
       WHERE "userId" = $2 AND "${move.column}" = $3 AND "id" = ANY($4::text[])`,
      to,
      userId,
      from,
      moved[move.name],
    ),
  );
}

function fieldsOf(person: RolodexPersonDetail): MergeFields {
  return {
    firstName: person.firstName,
    lastName: person.lastName,
    aliases: person.aliases,
    relationshipType: person.relationshipType,
    organization: person.organization,
    role: person.role,
    emails: person.emails,
    phones: person.phones,
    addresses: person.addresses,
    socials: person.socials as unknown as MergeFields["socials"],
    birthday: person.birthday,
    importantDates: person.importantDates as unknown as MergeFields["importantDates"],
    notes: person.notes,
    preferences: person.preferences,
    giftIdeas: person.giftIdeas,
    communicationNotes: person.communicationNotes,
    collaborationNotes: person.collaborationNotes,
    sensitivities: person.sensitivities,
  };
}

/** Fold `fromId`'s card into `keepId`'s. Returns the merge id for Undo. */
export async function mergePeople(userId: string, keepId: string, fromId: string): Promise<{ mergeId: string }> {
  requireCan(userId, "rolodex", "write");
  if (keepId === fromId) throw new Error("Those are the same card.");
  const [keep, from, state, gifts, circle, cadences] = await Promise.all([
    getPerson(userId, keepId),
    getPerson(userId, fromId),
    loadCleanupState(userId),
    listGifts(userId),
    loadCircle(userId),
    loadKeepInTouch(userId),
  ]);
  if (!keep || !from) throw new Error("One of those cards isn't in your Rolodex.");
  if (state.hidden.has(keepId) || state.hidden.has(fromId)) throw new Error(`${from.displayName} was already merged or hidden.`);
  // Gifts are keyed by person in the event log; moving them isn't built.
  if (gifts.some((gift) => gift.personId === fromId)) {
    throw new Error(`${from.displayName} has a gift list on the card that would go away. Move those gifts first.`);
  }

  const moved: Record<string, string[]> = {};
  await Promise.all(
    MOVES.map(async (move) => {
      const params: unknown[] = [userId, fromId];
      if (move.clash) params.push(keepId);
      const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT t."id" FROM "${move.table}" t WHERE t."userId" = $1 AND t."${move.column}" = $2 ${move.clash}`,
        ...params,
      );
      if (rows.length) moved[move.name] = rows.map((row) => row.id);
    }),
  );

  const mine = fieldsOf(keep);
  const theirs = fieldsOf(from);
  // A different spelling of the name stays findable on the kept card.
  if (normalizeName(from.displayName) !== normalizeName(keep.displayName)) theirs.aliases = [...theirs.aliases, from.displayName];
  const after = mergedFields(mine, theirs);
  const before = Object.fromEntries(
    Object.keys(after).map((field) => [field, mine[field as keyof MergeFields]]),
  ) as Partial<MergeFields>;
  const mergeId = randomUUID();
  const record: MergeRecord = {
    keepId,
    keepName: keep.displayName,
    fromId,
    fromName: from.displayName,
    moved,
    before,
    after,
  };
  await recordEvent({ userId, tool: "rolodex", type: MERGED_EVENT, refId: mergeId, meta: record as unknown as Prisma.InputJsonObject });
  await prisma.$transaction(repoint(userId, moved, fromId, keepId));
  if (Object.keys(after).length) await updatePerson(userId, keepId, after as Partial<CreatePersonInput>);
  if (circle.has(fromId) && !circle.has(keepId)) await setInCircle(userId, keepId, true, keep.displayName);
  const cadence = cadences.cadences.get(fromId);
  if (cadence && !cadences.setAt.has(keepId)) await setKeepInTouch(userId, keepId, cadence, keep.displayName);
  return { mergeId };
}

/** Take a merge back: rows return to the other card, which shows again. */
export async function undoMerge(userId: string, mergeId: string): Promise<{ keepId: string; fromId: string }> {
  requireCan(userId, "rolodex", "write");
  const state = await loadCleanupState(userId);
  const merge = state.merges.find((m) => m.mergeId === mergeId);
  if (!merge) throw new Error("That merge was already undone.");
  // The kept card has since been folded into another: its rows live there now.
  const later = state.merges.find((m) => m.fromId === merge.keepId);
  if (later) throw new Error(`Undo ${later.fromName} into ${later.keepName} first.`);
  const event = await findLatestEvent(userId, MERGED_EVENT, mergeId);
  const record = event?.meta as unknown as MergeRecord | undefined;
  if (!record) throw new Error("Could not find that merge.");
  await prisma.$transaction(repoint(userId, record.moved, record.keepId, record.fromId));
  const keep = await getPerson(userId, record.keepId);
  if (keep) {
    const restore = fieldsToRestore(record, fieldsOf(keep));
    if (Object.keys(restore).length) await updatePerson(userId, record.keepId, restore as Partial<CreatePersonInput>);
  }
  await recordEvent({
    userId,
    tool: "rolodex",
    type: MERGE_UNDONE_EVENT,
    refId: mergeId,
    meta: { keepName: record.keepName, fromName: record.fromName },
  });
  return { keepId: record.keepId, fromId: record.fromId };
}
