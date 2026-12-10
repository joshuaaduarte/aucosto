// The live day: gathers today's blocks, tracked time, the running timer and
// learned lengths for the pure forecast in src/lib/live-day.ts, and applies
// a proposed shift when the person taps it.
//
// Nothing moves on its own. "Shift the rest" locks the day first, so every
// moved block keeps its original window for planned vs actual
// (src/lib/plan-baseline.ts), and writes one `calendar.day_shifted` event so
// the whole shift can be undone in one tap. A block that no longer fits
// today stays where it was planned (it was planned and did not happen) and
// gets a copy at the same time tomorrow.
//
// Composes the calendar, time, durations and events services only.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { blockDisplayState } from "@/lib/block-work";
import { findDurationStat } from "@/lib/learned-durations";
import {
  forecastDay,
  guessFixed,
  liveLine,
  shouldOfferShift,
  type LiveBlock,
  type LiveDay,
  type LiveLine,
} from "@/lib/live-day";
import { localDayKey } from "@/lib/plan-baseline";
import {
  backingCalendarItemId,
  createCalendarItem,
  deleteCalendarItem,
  getCalendarItem,
  listCalendarItems,
  lockDayPlan,
  updateCalendarItem,
} from "@/lib/services/calendar";
import {
  findLatestEvent,
  listEventsForRefs,
  listEventsOfTypeSince,
  recordEvent,
} from "@/lib/services/events";
import { getRunningEntry, listEntriesBetween } from "@/lib/services/time";
import { listBlockWork } from "@/lib/services/time-calendar";
import { getLearnedDurations } from "@/lib/services/time-durations";

export const DAY_SHIFTED_EVENT = "calendar.day_shifted";
export const DAY_SHIFT_UNDONE_EVENT = "calendar.day_shift_undone";
export const DAY_SHIFT_DISMISSED_EVENT = "calendar.day_shift_dismissed";
export const BLOCK_FIXED_EVENT = "calendar.block_fixed_set";

function dayBounds(day: Date): { from: Date; to: Date } {
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from, to };
}

type ShiftMeta = {
  day?: string;
  moves?: Array<{ id: string; from: { s: string; e: string }; to: { s: string; e: string } }>;
  deferred?: Array<{ id: string; copyId: string }>;
};

/** Today's shifts that have not been undone, newest first. */
async function activeShifts(
  userId: string,
  from: Date,
): Promise<Array<{ batchId: string; at: Date; meta: ShiftMeta }>> {
  const [shifted, undone] = await Promise.all([
    listEventsOfTypeSince(userId, DAY_SHIFTED_EVENT, from, { limit: 50 }),
    listEventsOfTypeSince(userId, DAY_SHIFT_UNDONE_EVENT, from, { limit: 50 }),
  ]);
  const undoneIds = new Set(undone.map((event) => event.refId));
  return shifted
    .filter((event) => event.refId && !undoneIds.has(event.refId))
    .map((event) => ({
      batchId: event.refId!,
      at: event.at,
      meta: (event.meta ?? {}) as ShiftMeta,
    }));
}

export type LiveDayView = {
  day: LiveDay;
  /** Whether the slip is worth a line right now. */
  offer: boolean;
  line: LiveLine | null;
  /** Fixed or flexible per block id, after the person's own choices. */
  fixedById: Map<string, boolean>;
  /** The latest shift applied today that can still be undone. */
  lastShift: { batchId: string; moved: number; at: Date } | null;
};

const EMPTY_DAY: LiveDay = {
  rows: [],
  behindMinutes: 0,
  changes: [],
  atRisk: [],
  nextFixed: null,
  current: null,
};

async function computeLiveDay(
  userId: string,
  now: Date,
  formatTime: (date: Date) => string,
): Promise<LiveDayView> {
  const range = dayBounds(now);
  const [items, entries, running, stats, shifts, dismissed] = await Promise.all([
    listCalendarItems(userId, range),
    listEntriesBetween(userId, range),
    getRunningEntry(userId),
    getLearnedDurations(userId, now),
    activeShifts(userId, range.from),
    findLatestEvent(userId, DAY_SHIFT_DISMISSED_EVENT, localDayKey(now)),
  ]);
  const blocksOnDay = items.filter((item) => item.status !== "cancelled" && !item.allDay);
  const [work, fixedEvents] = await Promise.all([
    listBlockWork(userId, blocksOnDay),
    listEventsForRefs(
      userId,
      BLOCK_FIXED_EVENT,
      [...new Set(blocksOnDay.map((item) => backingCalendarItemId(item.id)))],
    ),
  ]);

  // The person's own fixed/flexible choices; the newest per block wins.
  const chosen = new Map<string, boolean>();
  for (const event of fixedEvents) {
    const meta = (event.meta ?? {}) as Record<string, unknown>;
    if (event.refId && typeof meta.fixed === "boolean") chosen.set(event.refId, meta.fixed);
  }
  const deferredIds = new Set(
    shifts.flatMap((shift) => (shift.meta.deferred ?? []).map((row) => row.id)),
  );

  const fixedById = new Map<string, boolean>();
  const blocks: LiveBlock[] = blocksOnDay.map((item) => {
    const readOnly = item.sourceTool === "feed" || item.sourceTool === "phone";
    const fixed = readOnly || (chosen.get(backingCalendarItemId(item.id)) ?? guessFixed(item));
    fixedById.set(item.id, fixed);
    const state = blockDisplayState(item.status, work.get(item.id));
    return {
      id: item.id,
      title: item.title,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      fixed,
      state: state === "done" || state === "worked" ? "done" : state === "in_progress" ? "in_progress" : "open",
      deferred: deferredIds.has(item.id),
    };
  });

  const runningBlock = running?.calendarEventId
    ? blocksOnDay.find((item) => backingCalendarItemId(item.id) === running.calendarEventId)
    : undefined;
  const day = forecastDay({
    now,
    blocks,
    running: running
      ? { startedAt: running.startedAt, blockId: runningBlock?.id ?? null, label: running.label }
      : null,
    tracked: entries
      .filter((entry) => entry.endedAt)
      .map((entry) => ({ startsAt: entry.startedAt, endsAt: entry.endedAt!, label: entry.label })),
    usualMinutes: (title) => findDurationStat(stats, title)?.usualMinutes ?? null,
  });

  const dismissedAt = (() => {
    const meta = (dismissed?.meta ?? {}) as Record<string, unknown>;
    return typeof meta.behindMinutes === "number" ? meta.behindMinutes : null;
  })();
  const offer = shouldOfferShift(day, dismissedAt);
  const latest = shifts[0];
  return {
    day,
    offer,
    line: offer ? liveLine(day, formatTime) : null,
    fixedById,
    lastShift: latest
      ? {
          batchId: latest.batchId,
          moved: (latest.meta.moves?.length ?? 0) + (latest.meta.deferred?.length ?? 0),
          at: latest.at,
        }
      : null,
  };
}

const defaultTime = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** The live day for the hub. Cosmetic read: an empty day on failure. */
export async function getLiveDay(
  userId: string,
  now: Date = new Date(),
  options: { formatTime?: (date: Date) => string; strict?: boolean } = {},
): Promise<LiveDayView> {
  requireCan(userId, "calendar", "read");
  try {
    return await computeLiveDay(userId, now, options.formatTime ?? defaultTime);
  } catch (error) {
    if (options.strict) throw error;
    console.error("[live-day] forecast failed", error);
    return { day: EMPTY_DAY, offer: false, line: null, fixedById: new Map(), lastShift: null };
  }
}

export type ShiftResult = {
  batchId: string;
  moved: Array<{ id: string; title: string; kind: "shift" | "shorten"; startsAt: Date; endsAt: Date }>;
  tomorrow: Array<{ id: string; copyId: string; title: string; startsAt: Date; endsAt: Date }>;
};

/**
 * Apply the current proposal: move the flexible blocks still ahead to their
 * forecast times, and give blocks that no longer fit a copy tomorrow. The
 * forecast is worked out again here, so it is always the day as it is now.
 */
export async function applyLiveShift(userId: string, now: Date = new Date()): Promise<ShiftResult> {
  requireCan(userId, "calendar", "write");
  const { day } = await computeLiveDay(userId, now, defaultTime);
  if (day.changes.length === 0) throw new Error("Nothing to shift: the day is on plan.");

  // Lock first, so each moved block keeps its original window.
  await lockDayPlan(userId, now);

  const batchId = `shift_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const moved: ShiftResult["moved"] = [];
  const tomorrow: ShiftResult["tomorrow"] = [];
  const moves: NonNullable<ShiftMeta["moves"]> = [];
  for (const change of day.changes) {
    if (change.kind === "tomorrow") {
      const source = await getCalendarItem(userId, change.id);
      if (!source) continue;
      const copy = await createCalendarItem(userId, {
        title: source.title,
        startsAt: change.to.startsAt,
        endsAt: change.to.endsAt,
        kind: source.kind,
        status: "tentative",
        notes: source.notes,
        location: source.location,
        sourceTool: source.sourceTool,
        sourceRefId: source.sourceRefId,
      });
      tomorrow.push({
        id: change.id,
        copyId: copy.id,
        title: copy.title,
        startsAt: copy.startsAt,
        endsAt: copy.endsAt,
      });
      continue;
    }
    const updated = await updateCalendarItem(userId, change.id, {
      startsAt: change.to.startsAt,
      endsAt: change.to.endsAt,
    });
    if (!updated) continue;
    // A repeating block's occurrence becomes its own row when it moves, so
    // the id to undo is the one that came back.
    moves.push({
      id: updated.id,
      from: { s: change.from.startsAt.toISOString(), e: change.from.endsAt.toISOString() },
      to: { s: change.to.startsAt.toISOString(), e: change.to.endsAt.toISOString() },
    });
    moved.push({
      id: updated.id,
      title: updated.title,
      kind: change.kind,
      startsAt: updated.startsAt,
      endsAt: updated.endsAt,
    });
  }

  await recordEvent({
    userId,
    tool: "calendar",
    type: DAY_SHIFTED_EVENT,
    refId: batchId,
    meta: {
      day: localDayKey(now),
      behindMinutes: day.behindMinutes,
      blocks: moved.length + tomorrow.length,
      moves,
      deferred: tomorrow.map((row) => ({ id: row.id, copyId: row.copyId })),
    },
  });
  return { batchId, moved, tomorrow };
}

/**
 * Take one shift back: blocks still where the shift put them return to
 * their earlier times, and tomorrow's copies are removed. A block moved
 * again since, or a copy with tracked time on it, is left alone.
 */
export async function undoLiveShift(
  userId: string,
  batchId: string,
): Promise<{ restored: number; kept: number }> {
  requireCan(userId, "calendar", "write");
  const [shifted, undone] = await Promise.all([
    findLatestEvent(userId, DAY_SHIFTED_EVENT, batchId),
    findLatestEvent(userId, DAY_SHIFT_UNDONE_EVENT, batchId),
  ]);
  if (!shifted) throw new Error("Nothing to undo.");
  if (undone) throw new Error("Already undone.");
  const meta = (shifted.meta ?? {}) as ShiftMeta;
  let restored = 0;
  let kept = 0;
  for (const move of meta.moves ?? []) {
    const item = await getCalendarItem(userId, move.id);
    if (
      item &&
      item.startsAt.getTime() === new Date(move.to.s).getTime() &&
      item.endsAt.getTime() === new Date(move.to.e).getTime()
    ) {
      await updateCalendarItem(userId, move.id, {
        startsAt: new Date(move.from.s),
        endsAt: new Date(move.from.e),
      });
      restored += 1;
    } else {
      kept += 1;
    }
  }
  const copies = (
    await Promise.all((meta.deferred ?? []).map((row) => getCalendarItem(userId, row.copyId)))
  ).filter((item): item is NonNullable<typeof item> => Boolean(item));
  const work = await listBlockWork(userId, copies);
  for (const copy of copies) {
    const linked = work.get(copy.id);
    if ((linked?.finishedCount ?? 0) > 0 || linked?.running) {
      kept += 1;
      continue;
    }
    await deleteCalendarItem(userId, copy.id);
    restored += 1;
  }
  await recordEvent({
    userId,
    tool: "calendar",
    type: DAY_SHIFT_UNDONE_EVENT,
    refId: batchId,
    meta: { restored, kept },
  });
  return { restored, kept };
}

/** "Keep my times": the line stays quiet until the slip grows. */
export async function dismissLiveShift(userId: string, now: Date = new Date()): Promise<void> {
  requireCan(userId, "calendar", "write");
  const { day } = await computeLiveDay(userId, now, defaultTime);
  await recordEvent({
    userId,
    tool: "calendar",
    type: DAY_SHIFT_DISMISSED_EVENT,
    refId: localDayKey(now),
    meta: { behindMinutes: day.behindMinutes },
  });
}

/** Mark a block fixed (never moved by a shift) or flexible. */
export async function setBlockFixed(userId: string, blockId: string, fixed: boolean): Promise<void> {
  requireCan(userId, "calendar", "write");
  const item = await getCalendarItem(userId, blockId);
  if (!item) throw new Error("That block isn't on the calendar any more.");
  if (item.sourceTool === "feed" || item.sourceTool === "phone") {
    throw new Error("Events from a linked calendar are always fixed.");
  }
  await recordEvent({
    userId,
    tool: "calendar",
    type: BLOCK_FIXED_EVENT,
    refId: backingCalendarItemId(item.id),
    meta: { fixed, title: item.title },
  });
}
