// "The Rolodex fills itself": a cross-tool orchestrator that turns finished
// time entries, completed tasks and done blocks that name someone into
// automatic contact rows, and matches old @mentions once the person exists.
// Composes services only (no prisma here). The matching rules are pure and
// tested in src/lib/person-names.ts.
//
// Contact is logged only once the thing happened: a time entry with an end,
// a task marked done, a block marked done (a block confirmed on "Did these
// happen?" becomes a finished time entry linked to it, so its title and notes
// are read through that entry).

import "server-only";
import { getTimeEntry, listCompletedSince } from "@/lib/services/time";
import { getDoItemText, listCompletedDoItemsSince, type DoItemText } from "@/lib/services/do";
import { backingCalendarItemId, getCalendarItem, listCalendarItems } from "@/lib/services/calendar";
import {
  addInteraction,
  getInteractionForSource,
  listPersons,
  listUnresolvedMentions,
  resolveMention,
  type RolodexMention,
} from "@/lib/services/rolodex";
import {
  countMentionsForSource,
  hasInteractionFromSources,
  linkedPairsForSources,
  loadNameCandidates,
  logAutomaticContact,
  recordAutoLinked,
} from "@/lib/services/rolodex-autolink";
import { processMentions, processMentionsMultiField } from "@/lib/mention-processor";
import { parseMentions } from "@/lib/mention-parser";
import {
  exactMentionMatches,
  findNamedPeople,
  sourceKey,
  type NameCandidate,
} from "@/lib/person-names";
import type { PeopleLinkSource } from "@/lib/services/people-link-schedule";

type SourceRecord = {
  kind: PeopleLinkSource["kind"];
  id: string;
  title: string;
  texts: string[];
  occurredAt: Date;
  /** Interactions from these records already count for this source. */
  related: Array<{ tool: string; id: string }>;
  /** For @mentions written through the assistant API (the UI processes its own). */
  mentions?: { tool: string; label?: string | null; notes?: string | null };
};

type TimeEntryLike = {
  id: string;
  label: string;
  notes: string | null;
  startedAt: Date;
  endedAt: Date | null;
  calendarEventId?: string | null;
};

type BlockCache = Map<string, { title: string; notes: string | null } | null>;

async function timeRecord(userId: string, entry: TimeEntryLike, blocks: BlockCache): Promise<SourceRecord | null> {
  if (!entry.endedAt) return null;
  const texts = [entry.label, entry.notes ?? ""];
  const related = [{ tool: "time", id: entry.id }];
  const blockId = entry.calendarEventId ?? null;
  if (blockId) {
    if (!blocks.has(blockId)) {
      const block = await getCalendarItem(userId, blockId).catch(() => null);
      blocks.set(blockId, block ? { title: block.title, notes: block.notes } : null);
    }
    const block = blocks.get(blockId);
    if (block) texts.push(block.title, block.notes ?? "");
    related.push({ tool: "calendar", id: blockId });
  }
  return {
    kind: "time",
    id: entry.id,
    title: entry.label,
    texts,
    occurredAt: entry.startedAt,
    related,
    mentions: { tool: "time", label: entry.label, notes: entry.notes },
  };
}

function taskRecord(task: DoItemText): SourceRecord | null {
  if (task.status !== "done") return null;
  return {
    kind: "task",
    id: task.id,
    title: task.title,
    texts: [task.title, task.notes ?? ""],
    occurredAt: task.completedAt ?? new Date(),
    related: [{ tool: "do", id: task.id }],
    mentions: { tool: "do", notes: task.notes },
  };
}

function blockRecord(block: { id: string; title: string; notes: string | null; startsAt: Date; status: string }): SourceRecord | null {
  if (block.status !== "done") return null;
  return {
    kind: "block",
    id: block.id,
    title: block.title,
    texts: [block.title, block.notes ?? ""],
    occurredAt: block.startsAt,
    related: [{ tool: "calendar", id: block.id }],
  };
}

async function loadRecord(userId: string, source: PeopleLinkSource): Promise<SourceRecord | null> {
  if (source.kind === "time") {
    const entry = await getTimeEntry(userId, source.id);
    return entry ? timeRecord(userId, entry, new Map()) : null;
  }
  if (source.kind === "task") {
    const task = await getDoItemText(userId, source.id);
    return task ? taskRecord(task) : null;
  }
  const block = await getCalendarItem(userId, source.id);
  return block ? blockRecord(block) : null;
}

/**
 * @mentions in records the assistant wrote. The app's own forms already ran
 * the mention processor, so this runs only when the record has @names and no
 * mention was recorded for it yet.
 */
async function processAgentMentions(userId: string, record: SourceRecord): Promise<void> {
  const m = record.mentions;
  if (!m) return;
  const text = [m.label ?? "", m.notes ?? ""].join("\n");
  if (parseMentions(text).length === 0) return;
  if ((await countMentionsForSource(userId, m.tool, record.id)) > 0) return;
  if (m.tool === "time") {
    await processMentionsMultiField(
      userId,
      { label: m.label, notes: m.notes },
      "time",
      record.id,
      `Mentioned in time entry: ${record.title}`,
      record.occurredAt,
    );
  } else if (m.notes?.trim()) {
    await processMentions(userId, m.notes, m.tool, record.id, "notes", `Mentioned in task: ${record.title}`, record.occurredAt);
  }
}

export type LinkOutcome = { linked: Array<{ personId: string; name: string }> };

async function linkRecord(
  userId: string,
  record: SourceRecord,
  ctx: { candidates: NameCandidate[]; pairs: Set<string>; dryRun: boolean },
): Promise<LinkOutcome> {
  const key = sourceKey(record.kind, record.id);
  const matches = findNamedPeople(record.texts.filter(Boolean).join("\n"), ctx.candidates);
  const fresh: Array<{ personId: string; name: string }> = [];
  for (const match of matches) {
    if (ctx.pairs.has(`${match.personId}|${key}`)) continue;
    // Already logged from this record (an @mention, a meeting attendee).
    if (await hasInteractionFromSources(userId, match.personId, record.related)) continue;
    fresh.push({ personId: match.personId, name: match.displayName });
  }
  if (fresh.length === 0 || ctx.dryRun) return { linked: fresh };

  const people: Array<{ personId: string; name: string; interactionId: string }> = [];
  for (const person of fresh) {
    const { interactionId } = await logAutomaticContact(userId, {
      personId: person.personId,
      title: record.title,
      occurredAt: record.occurredAt,
    });
    people.push({ ...person, interactionId });
    ctx.pairs.add(`${person.personId}|${key}`);
  }
  await recordAutoLinked(userId, key, { title: record.title, people });
  return { linked: fresh };
}

/** Link whoever one finished record names. Called after the response; see people-link-schedule.ts. */
export async function linkPeopleForSource(userId: string, source: PeopleLinkSource): Promise<LinkOutcome> {
  const record = await loadRecord(userId, source);
  if (!record) return { linked: [] };
  try {
    await processAgentMentions(userId, record);
  } catch (error) {
    console.error("[people-linking] mention processing failed", error);
  }
  const candidates = await loadNameCandidates(userId);
  if (candidates.length === 0) return { linked: [] };
  const pairs = await linkedPairsForSources(userId, [sourceKey(record.kind, record.id)]);
  return linkRecord(userId, record, { candidates, pairs, dryRun: false });
}

// ── Old @mentions ─────────────────────────────────────────────────────────

async function describeMentionSource(
  userId: string,
  mention: RolodexMention,
): Promise<{ title: string; occurredAt: Date }> {
  const fallback = { title: `Mentioned in ${mention.sourceTool}`, occurredAt: new Date(mention.createdAt) };
  try {
    if (mention.sourceTool === "time") {
      const entry = await getTimeEntry(userId, mention.sourceRecordId);
      if (entry) return { title: `Mentioned in time entry: ${entry.label}`, occurredAt: entry.startedAt };
    } else if (mention.sourceTool === "do") {
      const task = await getDoItemText(userId, mention.sourceRecordId);
      if (task) return { title: `Mentioned in task: ${task.title}`, occurredAt: task.completedAt ?? fallback.occurredAt };
    } else if (mention.sourceTool === "calendar") {
      const block = await getCalendarItem(userId, mention.sourceRecordId);
      if (block) return { title: `Mentioned in calendar event: ${block.title}`, occurredAt: block.startsAt };
    } else if (mention.sourceTool === "reflection") {
      return { title: "Mentioned in a reflection", occurredAt: fallback.occurredAt };
    }
  } catch (error) {
    console.error("[people-linking] mention source lookup failed", error);
  }
  return fallback;
}

/** Resolve one mention to a person and log the interaction its source stands for. */
async function resolveWithInteraction(userId: string, mention: RolodexMention, personId: string): Promise<void> {
  await resolveMention(userId, mention.id, personId);
  const existing = await getInteractionForSource(userId, personId, mention.sourceTool, mention.sourceRecordId);
  if (existing) return;
  const { title, occurredAt } = await describeMentionSource(userId, mention);
  await addInteraction(userId, personId, {
    title,
    occurredAt: occurredAt.toISOString(),
    sourceTool: mention.sourceTool,
    sourceRecordId: mention.sourceRecordId,
  });
}

export type MentionPassResult = { resolved: number; names: string[] };

/**
 * Unresolved @mentions whose name now points at exactly one person (display
 * name, first name, first + last, or alias; never a partial match).
 */
export async function resolvePendingMentions(
  userId: string,
  options: { dryRun?: boolean } = {},
): Promise<MentionPassResult> {
  const [mentions, people] = await Promise.all([listUnresolvedMentions(userId), listPersons(userId)]);
  if (mentions.length === 0 || people.length === 0) return { resolved: 0, names: [] };
  const candidates = people.map((p) => ({ ...p, hasHistory: !!p.lastInteractionAt }));
  let resolved = 0;
  const names = new Set<string>();
  for (const mention of mentions) {
    const matches = exactMentionMatches(mention.mentionedName, candidates);
    if (matches.length !== 1) continue;
    const person = matches[0]!;
    if (!options.dryRun) {
      try {
        await resolveWithInteraction(userId, mention, person.id);
      } catch (error) {
        console.error("[people-linking] resolving mention failed", error);
        continue;
      }
    }
    resolved += 1;
    names.add(person.displayName);
  }
  return { resolved, names: [...names] };
}

/** Resolve these mentions (all one name) to a person someone just picked. */
export async function resolveMentionsToPerson(userId: string, mentionIds: string[], personId: string): Promise<number> {
  const wanted = new Set(mentionIds);
  const mentions = (await listUnresolvedMentions(userId)).filter((m) => wanted.has(m.id));
  let count = 0;
  for (const mention of mentions) {
    await resolveWithInteraction(userId, mention, personId);
    count += 1;
  }
  return count;
}

// ── Catch-up (assistant action relink_people) ─────────────────────────────

export type RelinkResult = {
  days: number;
  preview: boolean;
  scanned: { timeEntries: number; tasks: number; blocks: number };
  /** Person + source pairs linked (or, in a preview, that would be). */
  links: number;
  people: string[];
  mentionsResolved: number;
  mentionNames: string[];
};

/**
 * Scan finished time entries, completed tasks and done blocks from the last
 * `days` days with the same rules, and resolve matchable mentions. Sources
 * already linked are skipped, so running it twice changes nothing.
 */
export async function relinkPeople(
  userId: string,
  options: { days: number; dryRun: boolean; now?: Date },
): Promise<RelinkResult> {
  const now = options.now ?? new Date();
  const since = new Date(now);
  since.setDate(since.getDate() - options.days);
  since.setHours(0, 0, 0, 0);

  const [entries, tasks, blocks, candidates] = await Promise.all([
    listCompletedSince(userId, since),
    listCompletedDoItemsSince(userId, since),
    listCalendarItems(userId, { from: since, to: now }),
    loadNameCandidates(userId),
  ]);
  const doneBlocks = blocks.filter((block) => block.status === "done" && backingCalendarItemId(block.id) === block.id);

  const blockCache: BlockCache = new Map();
  const records: SourceRecord[] = [];
  for (const entry of entries) {
    const record = await timeRecord(userId, entry, blockCache);
    if (record) records.push(record);
  }
  for (const task of tasks) {
    const record = taskRecord(task);
    if (record) records.push(record);
  }
  for (const block of doneBlocks) {
    const record = blockRecord(block);
    if (record) records.push(record);
  }

  const pairs = await linkedPairsForSources(
    userId,
    records.map((r) => sourceKey(r.kind, r.id)),
  );
  let links = 0;
  const names = new Set<string>();
  for (const record of records) {
    if (!options.dryRun) {
      try {
        await processAgentMentions(userId, record);
      } catch (error) {
        console.error("[people-linking] mention processing failed", error);
      }
    }
    if (candidates.length === 0) continue;
    try {
      const outcome = await linkRecord(userId, record, { candidates, pairs, dryRun: options.dryRun });
      links += outcome.linked.length;
      for (const person of outcome.linked) names.add(person.name);
    } catch (error) {
      console.error("[people-linking] relink failed for", record.kind, record.id, error);
    }
  }

  const mentions = await resolvePendingMentions(userId, { dryRun: options.dryRun });
  return {
    days: options.days,
    preview: options.dryRun,
    scanned: { timeEntries: entries.length, tasks: tasks.length, blocks: doneBlocks.length },
    links,
    people: [...names].sort((a, b) => a.localeCompare(b)),
    mentionsResolved: mentions.resolved,
    mentionNames: mentions.names,
  };
}
