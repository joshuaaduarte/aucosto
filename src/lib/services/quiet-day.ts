// Quiet-day filling: on a day with no plan and nothing logged but what the
// phone added by itself, Today drafts the day so far from your usual day and
// the phone's drives and walks (rules in src/lib/quiet-day.ts). One tap logs
// it; Undo takes it back. Event log only, no table:
//   time.quiet_day_filled    refId = day, meta = { day, ids, count, minutes }
//   time.quiet_day_undone    refId = day
//   time.quiet_day_dismissed refId = day ("Not today" / "OK" hides the card)
// Composes the time, calendar, rhythms, streaks and events services only.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { localDayKey, isPlannableBlock } from "@/lib/plan-baseline";
import { MOTION_NOTE } from "@/lib/motion-trips";
import {
  QUIET_DAY_NOTE,
  draftQuietDay,
  isQuietDay,
  quietDayStart,
  quietHeadline,
  suggestQuietLabels,
  type QuietDayView,
} from "@/lib/quiet-day";
import { templateLearningLine } from "@/lib/day-template";
import { listCalendarItems } from "@/lib/services/calendar";
import { getUsualDay } from "@/lib/services/day-draft";
import { listEventsOfTypeSince, recordEvent, findLatestEvent } from "@/lib/services/events";
import { getTodayWakeStatus } from "@/lib/services/rhythms";
import { listRestDays } from "@/lib/services/streaks";
import { createPastEntry, deleteEntry, listEntriesBetween } from "@/lib/services/time";

export const QUIET_FILLED_EVENT = "time.quiet_day_filled";
export const QUIET_UNDONE_EVENT = "time.quiet_day_undone";
export const QUIET_DISMISSED_EVENT = "time.quiet_day_dismissed";

/** How far back the one-tap names look. */
const LABEL_LOOKBACK_DAYS = 14;

function startOfLocalDay(date: Date, offsetDays = 0): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + offsetDays);
  return day;
}

/** "9:00–11:30 AM", formatted on the server (pinned to the owner's zone). */
function rangeLabel(start: Date, end: Date): string {
  const time = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const from = time(start);
  const to = time(end);
  // "7:00–7:45 AM" when both ends share AM/PM.
  const sameHalf = from.slice(-2) === to.slice(-2);
  return `${sameHalf ? from.slice(0, -3) : from}–${to}`;
}

const isPhoneEntry = (entry: { notes: string | null }) => Boolean(entry.notes?.includes(MOTION_NOTE));
const minutesBetween = (start: Date, end: Date) => Math.round((end.getTime() - start.getTime()) / 60_000);

type FillRecord = { at: Date; ids: string[]; count: number; minutes: number };

/** Today's latest fill that wasn't undone, and whether the card was dismissed. */
async function todaysMarks(userId: string, now: Date): Promise<{ fill: FillRecord | null; dismissed: boolean }> {
  const since = startOfLocalDay(now);
  const day = localDayKey(now);
  const [filled, undone, dismissed] = await Promise.all([
    listEventsOfTypeSince(userId, QUIET_FILLED_EVENT, since, { limit: 10 }),
    listEventsOfTypeSince(userId, QUIET_UNDONE_EVENT, since, { limit: 10 }),
    listEventsOfTypeSince(userId, QUIET_DISMISSED_EVENT, since, { limit: 10 }),
  ]);
  const latestFill = filled.find((event) => event.refId === day) ?? null;
  const latestUndo = undone.find((event) => event.refId === day) ?? null;
  let fill: FillRecord | null = null;
  if (latestFill && !(latestUndo && latestUndo.at >= latestFill.at)) {
    const meta = (latestFill.meta ?? {}) as Record<string, unknown>;
    fill = {
      at: latestFill.at,
      ids: Array.isArray(meta.ids) ? meta.ids.filter((id): id is string => typeof id === "string") : [],
      count: typeof meta.count === "number" ? meta.count : 0,
      minutes: typeof meta.minutes === "number" ? meta.minutes : 0,
    };
  }
  return { fill, dismissed: dismissed.some((event) => event.refId === day) };
}

/** label (lower case) → category, from recent entries. */
function categoryByLabel(entries: Array<{ label: string; category: string | null }>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const entry of entries) {
    const key = entry.label.trim().toLowerCase();
    if (key && entry.category) out.set(key, entry.category);
  }
  return out;
}

/**
 * What the Today card shows: a draft of the day so far on a quiet day, the
 * "logged N" line after a fill, or null. Owner tools only. Never throws.
 */
export async function getQuietDay(userId: string, now: Date = new Date()): Promise<QuietDayView | null> {
  requireCan(userId, "time", "read");
  try {
    const dayStart = startOfLocalDay(now);
    const day = localDayKey(now);
    const marks = await todaysMarks(userId, now);
    // "Not today" (before a fill) and "OK" (after one) both hide the card.
    if (marks.dismissed) return null;
    if (marks.fill) {
      return { state: "filled", day, count: marks.fill.count, minutes: marks.fill.minutes };
    }

    const [todayEntries, calendar, restDays] = await Promise.all([
      listEntriesBetween(userId, { from: dayStart, to: now }),
      listCalendarItems(userId, { from: dayStart, to: startOfLocalDay(now, 1) }),
      listRestDays(userId, dayStart),
    ]);
    // Yesterday's late entry that ran past midnight isn't today's logging.
    const entries = todayEntries.filter((entry) => entry.startedAt >= dayStart || !entry.endedAt);
    const plannedBlocks = calendar.filter(
      (item) => item.status !== "cancelled" && isPlannableBlock(item),
    ).length;
    const quiet = isQuietDay({
      now,
      entries: entries.map((entry) => ({
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        fromPhone: isPhoneEntry(entry),
      })),
      plannedBlocks,
      restDay: restDays.has(day),
    });
    if (!quiet) return null;

    const [usualDay, wake, recent] = await Promise.all([
      getUsualDay(userId, now),
      getTodayWakeStatus(userId).catch(() => null),
      listEntriesBetween(userId, { from: startOfLocalDay(now, -LABEL_LOOKBACK_DAYS), to: dayStart }),
    ]);
    const phone = entries
      .filter((entry) => entry.endedAt)
      .map((entry) => ({
        label: entry.label,
        startsAt: entry.startedAt < dayStart ? dayStart : entry.startedAt,
        endsAt: entry.endedAt! > now ? now : entry.endedAt!,
      }))
      .filter((span) => span.endsAt > span.startsAt);
    const usual = usualDay.blocks.map((block) => ({
      title: block.title,
      startsAt: block.startsAt,
      endsAt: block.endsAt,
    }));
    const start = quietDayStart({ now, wakeTime: wake?.wakeTime ?? null, usual, phone });
    const rows = draftQuietDay({ now, dayStart: start, usual, phone });
    const phoneMinutes = phone.reduce((sum, span) => sum + minutesBetween(span.startsAt, span.endsAt), 0);
    const labels = suggestQuietLabels(
      recent
        .filter((entry) => entry.endedAt)
        .map((entry) => ({
          label: entry.label,
          category: entry.category,
          minutes: minutesBetween(entry.startedAt, entry.endedAt!),
          fromPhone: isPhoneEntry(entry),
        })),
    );
    return {
      state: "draft",
      day,
      headline: quietHeadline(start, phoneMinutes),
      rows: rows.map((row) =>
        row.kind === "usual"
          ? {
              kind: "usual" as const,
              title: row.title,
              startsAtIso: row.startsAt.toISOString(),
              endsAtIso: row.endsAt.toISOString(),
              when: rangeLabel(row.startsAt, row.endsAt),
              minutes: row.minutes,
            }
          : {
              kind: "gap" as const,
              startsAtIso: row.startsAt.toISOString(),
              endsAtIso: row.endsAt.toISOString(),
              when: rangeLabel(row.startsAt, row.endsAt),
              minutes: row.minutes,
            },
      ),
      phone: phone
        .filter((span) => span.endsAt > start)
        .map((span) => ({
          label: span.label,
          startsAtIso: span.startsAt.toISOString(),
          endsAtIso: span.endsAt.toISOString(),
          when: rangeLabel(span.startsAt, span.endsAt),
          minutes: minutesBetween(span.startsAt, span.endsAt),
        })),
      labels,
      learning: templateLearningLine(usualDay.template),
    };
  } catch (error) {
    console.error("[quiet-day] load failed", error);
    return null;
  }
}

export type QuietFillRow = { title: string; startsAt: Date; endsAt: Date };

/**
 * Log the confirmed rows as finished time entries. Rows must be today and
 * not in the future; a row that overlaps something logged since the card
 * loaded is skipped rather than doubled.
 */
export async function fillQuietDay(
  userId: string,
  rows: QuietFillRow[],
  now: Date = new Date(),
): Promise<{ day: string; created: number; skipped: number; minutes: number }> {
  requireCan(userId, "time", "write");
  const dayStart = startOfLocalDay(now);
  const day = localDayKey(now);
  const latest = new Date(now.getTime() + 60_000);
  const [existing, recent] = await Promise.all([
    listEntriesBetween(userId, { from: dayStart, to: latest }),
    listEntriesBetween(userId, { from: startOfLocalDay(now, -LABEL_LOOKBACK_DAYS), to: dayStart }),
  ]);
  const categories = categoryByLabel(recent);
  const taken = existing.map((entry) => ({ startsAt: entry.startedAt, endsAt: entry.endedAt ?? now }));
  const ids: string[] = [];
  let skipped = 0;
  let minutes = 0;
  const sorted = [...rows].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const row of sorted) {
    const title = row.title.trim();
    const valid =
      title.length > 0 &&
      row.startsAt >= dayStart &&
      row.endsAt <= latest &&
      row.endsAt > row.startsAt;
    const overlaps = taken.some((span) => span.startsAt < row.endsAt && span.endsAt > row.startsAt);
    if (!valid || overlaps) {
      skipped += 1;
      continue;
    }
    const entry = await createPastEntry(userId, {
      label: title,
      category: categories.get(title.toLowerCase()) ?? null,
      notes: QUIET_DAY_NOTE,
      startedAt: row.startsAt,
      endedAt: row.endsAt,
    });
    ids.push(entry.id);
    taken.push({ startsAt: row.startsAt, endsAt: row.endsAt });
    minutes += minutesBetween(row.startsAt, row.endsAt);
  }
  if (ids.length > 0) {
    await recordEvent({
      userId,
      tool: "time",
      type: QUIET_FILLED_EVENT,
      refId: day,
      meta: { day, ids, count: ids.length, minutes },
    });
  }
  return { day, created: ids.length, skipped, minutes };
}

/** Take back today's fill: deletes the entries it made. */
export async function undoQuietDay(userId: string, now: Date = new Date()): Promise<{ removed: number }> {
  requireCan(userId, "time", "write");
  const { fill } = await todaysMarks(userId, now);
  if (!fill) throw new Error("Nothing to undo.");
  for (const id of fill.ids) await deleteEntry(userId, id);
  const day = localDayKey(now);
  await recordEvent({
    userId,
    tool: "time",
    type: QUIET_UNDONE_EVENT,
    refId: day,
    meta: { day, removed: fill.ids.length },
  });
  return { removed: fill.ids.length };
}

/** "Not today": hide the card until tomorrow. */
export async function dismissQuietDay(userId: string, now: Date = new Date()): Promise<void> {
  requireCan(userId, "time", "write");
  const day = localDayKey(now);
  const already = await findLatestEvent(userId, QUIET_DISMISSED_EVENT, day);
  if (already) return;
  await recordEvent({ userId, tool: "time", type: QUIET_DISMISSED_EVENT, refId: day, meta: { day } });
}
