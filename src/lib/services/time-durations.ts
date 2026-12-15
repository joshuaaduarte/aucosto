// Learned durations and running-timer checks (see src/lib/learned-durations.ts
// for the rules and data minimums). Composes the time, calendar and events
// services only — no prisma here.
//
// A session is one block occurrence with the time entries linked to it
// (planned vs actual), or one unlinked entry (actual only, keyed by its label).

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  ESTIMATED_MARKER,
  MAX_SESSION_AGE_DAYS,
  durationKey,
  findDurationStat,
  summarizeDurations,
  timerCheck,
  type DurationSession,
  type DurationStat,
  type TimerCheck,
} from "@/lib/learned-durations";
import { ACTIVITY_ALIAS_EVENT, collapseAliases, type ActivityAliases } from "@/lib/activity-names";
import { MOTION_NOTE } from "@/lib/motion-trips";
import { localDayKey, plannedWindow } from "@/lib/plan-baseline";
import {
  backingCalendarItemId,
  getCalendarItem,
  listCalendarItems,
  listPlanBaselines,
} from "@/lib/services/calendar";
import { listEventsOfTypeSince } from "@/lib/services/events";
import { listEntriesBetween, type RunningTimeEntry } from "@/lib/services/time";

/** Mirrors CONFIRM_LOGGED_EVENT in src/lib/event-confirmations.ts. */
const CONFIRM_LOGGED_EVENT = "calendar.confirm_logged";

const minutesBetween = (start: Date, end: Date) =>
  Math.round((end.getTime() - start.getTime()) / 60_000);

/**
 * Times were guessed, not measured. Entries the phone timed from its motion
 * data carry the "(est.)" marker too, but their start and end are real.
 */
function isGuessed(notes: string | null | undefined): boolean {
  const text = notes ?? "";
  return text.includes(ESTIMATED_MARKER) && !text.includes(MOTION_NOTE);
}

/** Joined activity names (from key -> into key). Empty on failure. */
export async function listActivityAliases(userId: string): Promise<ActivityAliases> {
  requireCan(userId, "time", "read");
  try {
    return collapseAliases(
      await listEventsOfTypeSince(userId, ACTIVITY_ALIAS_EVENT, new Date(0), { limit: 1000 }),
    );
  } catch (error) {
    console.error("[durations] alias read failed", error);
    return new Map();
  }
}

/** Real sessions over the last 90 days, grouped into stats. */
async function loadSessions(userId: string, now: Date): Promise<DurationSession[]> {
  const from = new Date(now.getTime() - MAX_SESSION_AGE_DAYS * 86_400_000);
  const [entries, items, confirmations] = await Promise.all([
    listEntriesBetween(userId, { from, to: now }),
    listCalendarItems(userId, { from, to: now }),
    listEventsOfTypeSince(userId, CONFIRM_LOGGED_EVENT, from, { limit: 2000 }),
  ]);
  const baselines = await listPlanBaselines(
    userId,
    items.map((item) => item.id),
  );

  const confirmedEntryIds = new Set<string>();
  for (const event of confirmations) {
    const meta = event.meta as Record<string, unknown> | null;
    // "Different times" confirmations were typed in, so they're real.
    if (meta && typeof meta.entryId === "string" && meta.adjusted !== true) {
      confirmedEntryIds.add(meta.entryId);
    }
  }

  // Block occurrences by (backing id, local day): recurring blocks share one
  // backing id, so the day tells their occurrences apart.
  const occurrences = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    if (item.status === "cancelled") continue;
    occurrences.set(`${backingCalendarItemId(item.id)}|${localDayKey(item.startsAt)}`, item);
  }

  const linked = new Map<string, { item: (typeof items)[number]; entries: typeof entries }>();
  const sessions: DurationSession[] = [];
  for (const entry of entries) {
    if (!entry.endedAt || entry.startedAt < from) continue;
    const occurrence = entry.calendarEventId
      ? occurrences.get(`${entry.calendarEventId}|${localDayKey(entry.startedAt)}`)
      : undefined;
    if (occurrence) {
      const group = linked.get(occurrence.id) ?? { item: occurrence, entries: [] };
      group.entries.push(entry);
      linked.set(occurrence.id, group);
      continue;
    }
    sessions.push({
      key: durationKey(entry.label),
      label: entry.label,
      startedAt: entry.startedAt,
      actualMinutes: minutesBetween(entry.startedAt, entry.endedAt),
      plannedMinutes: null,
      estimated: isGuessed(entry.notes),
      confirmedAsPlanned: confirmedEntryIds.has(entry.id),
    });
  }

  for (const { item, entries: group } of linked.values()) {
    const planned = plannedWindow(item, baselines.byId.get(item.id));
    sessions.push({
      key: durationKey(item.title),
      label: item.title,
      startedAt: group[0]!.startedAt,
      actualMinutes: group.reduce(
        (sum, entry) => sum + minutesBetween(entry.startedAt, entry.endedAt!),
        0,
      ),
      plannedMinutes: minutesBetween(planned.startsAt, planned.endsAt),
      estimated: group.some((entry) => isGuessed(entry.notes)),
      confirmedAsPlanned: group.some((entry) => confirmedEntryIds.has(entry.id)),
    });
  }

  return sessions;
}

// Durations move slowly and the timer bar asks on every page while a timer
// runs, so a short per-instance memo keeps that from re-reading 90 days of
// entries on each navigation. The Time page passes `fresh` to skip it.
const MEMO_MS = 10 * 60 * 1000;
const memo = new Map<string, { at: number; stats: DurationStat[] }>();

/** Forget the memo after a join, so the next read shows it. */
export function clearLearnedDurationsMemo(userId: string): void {
  memo.delete(userId);
}

/** Learned durations, newest first. Cosmetic read: empty on failure. */
export async function getLearnedDurations(
  userId: string,
  now: Date = new Date(),
  options: { fresh?: boolean } = {},
): Promise<DurationStat[]> {
  requireCan(userId, "time", "read");
  const cached = memo.get(userId);
  if (!options.fresh && cached && now.getTime() - cached.at < MEMO_MS) return cached.stats;
  try {
    const [sessions, aliases] = await Promise.all([
      loadSessions(userId, now),
      listActivityAliases(userId),
    ]);
    const stats = summarizeDurations(sessions, now, aliases);
    memo.set(userId, { at: now.getTime(), stats });
    return stats;
  } catch (error) {
    console.error("[durations] load failed", error);
    return [];
  }
}

export type RunningTimerCheck = TimerCheck & {
  entryId: string;
  label: string;
  startedAt: Date;
  /** Past the check time right now. */
  overdue: boolean;
  /** The linked block's planned end (kept original if it moved), when linked. */
  plannedEndsAt: Date | null;
};

/**
 * When the running timer should get a "still on this?", using its linked
 * block's planned length (the kept original if the block moved) and the
 * block's history. Never throws; falls back to the 4-hour rule.
 */
export async function getRunningTimerCheck(
  userId: string,
  running: Pick<RunningTimeEntry, "id" | "label" | "startedAt" | "calendarEventId">,
  now: Date = new Date(),
  stats?: DurationStat[],
): Promise<RunningTimerCheck> {
  requireCan(userId, "time", "read");
  let plannedMinutes: number | null = null;
  let plannedEndsAt: Date | null = null;
  let title = running.label;
  try {
    if (running.calendarEventId) {
      const item = await getCalendarItem(userId, running.calendarEventId);
      if (item) {
        const baselines = await listPlanBaselines(userId, [item.id]);
        const planned = plannedWindow(item, baselines.byId.get(item.id));
        plannedMinutes = minutesBetween(planned.startsAt, planned.endsAt);
        plannedEndsAt = planned.endsAt;
        title = item.title;
      }
    }
  } catch (error) {
    console.error("[durations] running timer plan lookup failed", error);
  }
  const allStats = stats ?? (await getLearnedDurations(userId, now));
  const stat = findDurationStat(allStats, title) ?? findDurationStat(allStats, running.label);
  const check = timerCheck({ startedAt: running.startedAt, plannedMinutes, stat });
  return {
    ...check,
    entryId: running.id,
    label: running.label,
    startedAt: running.startedAt,
    overdue: now >= check.checkAt,
    plannedEndsAt,
  };
}
