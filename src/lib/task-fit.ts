// "Fit my tasks": Today tasks that have no time yet get a proposed slot in
// the day's open time. Pure and deterministic: the caller passes the tasks,
// the busy windows and the clock; nothing here reads the DB. The service
// (src/lib/services/task-fit.ts) gathers inputs and writes the blocks.
// Tested in tests/task-fit.test.ts.

import { LIVE_DAY_END_HOUR } from "./live-day";
import { isWorkingHours } from "./phone-nudges";
import { PLAN_BLOCK_CAP, WORK_BUFFER_MINUTES } from "./plan-load";

export const FIT_DEFAULT_MINUTES = 30;
export const FIT_MIN_MINUTES = 10;
/** Longest single block. A longer task is split into chunks of at most this. */
export const FIT_MAX_MINUTES = 120;
/** A task longer than FIT_MAX_MINUTES is split into chunks of at most this. */
export const FIT_CHUNK_MINUTES = 90;
/** Longest task the planner will place at all (split into chunks). */
export const FIT_MAX_TOTAL_MINUTES = 240;
/** Most blocks one fit may add (chunks count one each). */
export const FIT_MAX_BLOCKS = PLAN_BLOCK_CAP;
/**
 * Work runs over (about a quarter for Josh), so a work task sized from a
 * guess, not from history, gets this much more time.
 */
export const WORK_OVERRUN = 1.25;
export const FIT_MAX_TASKS = 6;
export const FIT_BUFFER_MINUTES = 5;
/**
 * Local wall-clock bounds of the day the planner fills: half an hour before
 * the day ends for the live forecast (bed by 9), so a task never runs into
 * winding down. One day end for every fill.
 */
export const FIT_WIND_DOWN_MINUTES = 30;
export const FIT_DAY_END = {
  hour: LIVE_DAY_END_HOUR - 1,
  minute: 60 - FIT_WIND_DOWN_MINUTES,
};
export const FIT_EARLIEST_HOUR = 6;
/** A future day starts at its first open time after this. */
export const FIT_FUTURE_START_HOUR = 8;

const MINUTE = 60_000;
const STEP_MS = 5 * MINUTE;

/** Working hours for work tasks (matches `isWorkingHours`). */
const WORK_START = { hour: 8, minute: 0 };
const WORK_END = { hour: 17, minute: 30 };

export type FitTask = {
  id: string;
  title: string;
  estimatedMinutes: number | null;
  /**
   * A work task that isn't due today or overdue: only placed inside working
   * hours (weekdays 8:00 to 17:30, `isWorkingHours`). Josh, 2026-12-14: no
   * work tasks suggested in his own time unless they really need doing.
   */
  workHoursOnly?: boolean;
  /** A work task: gets the 15-minute breather after it (work runs over). */
  work?: boolean;
  /** Due date (YYYY-MM-DD), used to put what's due first. */
  dueOn?: string | null;
};

export type FitCandidate = FitTask & {
  lane: string;
  /** Lane after task dates are applied (a task whose day has come reads as today). */
  effectiveLane?: string | null;
  status: string;
};

export type BusyWindow = {
  startsAt: Date;
  endsAt: Date;
  /** Room to leave after it (15 after a work block), else the default 5. */
  bufferAfterMinutes?: number;
};

export type FitDurationSource = "estimate" | "history" | "safe" | "default";

export type PlacedTask = {
  taskId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
  source: FitDurationSource;
  /** Set when a long task was split: this is chunk `index` (from 1) of `of`. */
  part?: { index: number; of: number };
};

export type UnplacedReason = "no_room" | "day_over" | "limit" | "after_hours" | "cap";

export type UnplacedTask = {
  taskId: string;
  title: string;
  minutes: number;
  reason: UnplacedReason;
};

export type FitResult = {
  placed: PlacedTask[];
  unplaced: UnplacedTask[];
  /** Where placement started (null when the day has no time left). */
  startAt: Date | null;
  dayEnd: Date;
};

/**
 * Which tasks the planner should try: open Today-lane tasks (not done, not
 * waiting) that don't already have a block on the day. Kept as one small
 * function so what "in Today" means can change in one place.
 */
export function tasksToFit<T extends FitCandidate>(
  items: T[],
  alreadyPlannedTaskIds: Set<string>,
): T[] {
  return items.filter(
    (item) =>
      (item.effectiveLane ?? item.lane) === "today" &&
      item.status !== "done" &&
      item.status !== "waiting" &&
      !alreadyPlannedTaskIds.has(item.id),
  );
}

/**
 * How long to plan for a task, from the long end of the evidence:
 *  - your history: the 80th percentile once there are 10 sessions, else the
 *    middle once there are 5;
 *  - your own estimate, padded a quarter for work tasks (work runs over);
 *  - else 30 minutes (also padded for work).
 * When there's both an estimate and history, the longer one wins: guesses
 * run short even when you know they do (the planning fallacy), and a longer
 * estimate is a choice you made. Kept between 10 minutes and 4 hours; over
 * 2 hours is split into chunks when placed.
 */
export function fitMinutes(
  estimatedMinutes: number | null,
  usualMinutes: number | null,
  options: { safeMinutes?: number | null; work?: boolean } = {},
): { minutes: number; source: FitDurationSource } {
  const pad = options.work ? WORK_OVERRUN : 1;
  const history =
    options.safeMinutes && options.safeMinutes > 0
      ? { minutes: options.safeMinutes, source: "safe" as const }
      : usualMinutes && usualMinutes > 0
        ? { minutes: usualMinutes, source: "history" as const }
        : null;
  const guess =
    estimatedMinutes && estimatedMinutes > 0
      ? { minutes: estimatedMinutes * pad, source: "estimate" as const }
      : null;
  const pick =
    history && guess
      ? history.minutes > guess.minutes
        ? history
        : guess
      : (history ?? guess ?? { minutes: FIT_DEFAULT_MINUTES * pad, source: "default" as const });
  const rounded = pick.minutes >= 15 ? Math.round(pick.minutes / 5) * 5 : Math.round(pick.minutes);
  return {
    minutes: Math.min(FIT_MAX_TOTAL_MINUTES, Math.max(FIT_MIN_MINUTES, rounded)),
    source: pick.source,
  };
}

/** Split a long task into near-equal chunks of at most FIT_CHUNK_MINUTES. */
export function fitChunks(minutes: number): number[] {
  if (minutes <= FIT_MAX_MINUTES) return [minutes];
  const count = Math.ceil(minutes / FIT_CHUNK_MINUTES);
  const base = Math.floor(minutes / count / 5) * 5;
  const chunks = Array.from({ length: count }, () => base);
  let rest = minutes - base * count;
  for (let i = 0; rest > 0; i = (i + 1) % count) {
    const add = Math.min(5, rest);
    chunks[i]! += add;
    rest -= add;
  }
  return chunks;
}

/**
 * The order tasks are tried in: overdue first, then due on the day, then by
 * nearest due date, then the order you keep them in. Stable.
 */
export function orderForFit<T extends { dueOn?: string | null }>(tasks: T[]): T[] {
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => {
      const da = a.task.dueOn ?? null;
      const db = b.task.dueOn ?? null;
      if (da && db && da !== db) return da < db ? -1 : 1;
      if (da && !db) return -1;
      if (!da && db) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.task);
}

function roundUpTo5(ms: number): number {
  return Math.ceil(ms / STEP_MS) * STEP_MS;
}

function atLocal(day: Date, hour: number, minute = 0): Date {
  const value = new Date(day);
  value.setHours(hour, minute, 0, 0);
  return value;
}

/**
 * Where placement may start on `day`: today, now rounded up to the next five
 * minutes (never before 6:00); a future day, 8:00; a past day, nothing.
 */
export function fitWindow(day: Date, now: Date): { startAt: Date | null; dayEnd: Date } {
  const dayStart = atLocal(day, 0);
  const dayEnd = atLocal(day, FIT_DAY_END.hour, FIT_DAY_END.minute);
  const todayStart = atLocal(now, 0);
  if (dayStart.getTime() < todayStart.getTime()) return { startAt: null, dayEnd };
  if (dayStart.getTime() > todayStart.getTime()) {
    return { startAt: atLocal(day, FIT_FUTURE_START_HOUR), dayEnd };
  }
  const earliest = atLocal(day, FIT_EARLIEST_HOUR).getTime();
  const start = Math.max(earliest, roundUpTo5(now.getTime()));
  return { startAt: start < dayEnd.getTime() ? new Date(start) : null, dayEnd };
}

/**
 * Place tasks first-fit, in the order given, into the open gaps of a day.
 * Busy windows (planned blocks, tracked and running time) get a buffer after
 * them (five minutes, fifteen after work), and so does each placed task.
 * Nothing already planned moves; drafts never overlap. At most six tasks,
 * and never past the day's block cap (8) counting what's already planned.
 * A task over two hours is split into chunks that all fit, or none do.
 */
export function fitTasksIntoDay(input: {
  tasks: Array<FitTask & { minutes: number; source: FitDurationSource }>;
  busy: BusyWindow[];
  day: Date;
  now: Date;
  /** Start looking here instead of 8:00 on a future day (never before now today). */
  dayStart?: Date;
  dayEnd?: Date;
  maxTasks?: number;
  bufferMinutes?: number;
  /** Blocks already planned on the day, toward the block cap. */
  blocksOnDay?: number;
  blockCap?: number;
}): FitResult {
  const window = fitWindow(input.day, input.now);
  const dayEnd = input.dayEnd ?? window.dayEnd;
  const maxTasks = input.maxTasks ?? FIT_MAX_TASKS;
  const bufferMinutes = input.bufferMinutes ?? FIT_BUFFER_MINUTES;
  const bufferMs = bufferMinutes * MINUTE;
  const roomForBlocks = Math.min(
    FIT_MAX_BLOCKS,
    Math.max(0, (input.blockCap ?? PLAN_BLOCK_CAP) - (input.blocksOnDay ?? 0)),
  );
  const placed: PlacedTask[] = [];
  const unplaced: UnplacedTask[] = [];

  // Occupied spans in ms, each extended by the buffer after it.
  const occupied = input.busy
    .filter((span) => span.endsAt > span.startsAt)
    .map((span) => ({
      start: span.startsAt.getTime(),
      end: span.endsAt.getTime() + (span.bufferAfterMinutes ?? bufferMinutes) * MINUTE,
    }));

  const isToday = atLocal(input.day, 0).getTime() === atLocal(input.now, 0).getTime();
  const startMs =
    window.startAt && input.dayStart
      ? isToday
        ? Math.max(window.startAt.getTime(), input.dayStart.getTime())
        : input.dayStart.getTime()
      : (window.startAt?.getTime() ?? null);
  const endMs = dayEnd.getTime();
  let tasksPlaced = 0;

  const findSlot = (fromMs: number, untilMs: number, lengthMs: number): number | null => {
    const candidates = [
      fromMs,
      ...occupied.map((span) => roundUpTo5(span.end)).filter((at) => at > fromMs),
    ].sort((a, b) => a - b);
    for (const at of candidates) {
      const end = at + lengthMs;
      if (end > untilMs) return null;
      if (!occupied.some((span) => span.start < end && span.end > at)) return at;
    }
    return null;
  };

  for (const task of input.tasks) {
    const unplace = (reason: UnplacedReason) =>
      unplaced.push({ taskId: task.id, title: task.title, minutes: task.minutes, reason });
    if (tasksPlaced >= maxTasks) {
      unplace("limit");
      continue;
    }
    if (startMs === null || startMs >= endMs) {
      unplace("day_over");
      continue;
    }
    const chunks = fitChunks(task.minutes);
    if (placed.length + chunks.length > roomForBlocks) {
      unplace("cap");
      continue;
    }
    // Work tasks not due yet only go inside working hours: start no earlier
    // than 8:00 and end by 17:30 on a weekday.
    const workStart = atLocal(input.day, WORK_START.hour, WORK_START.minute).getTime();
    const workEnd = atLocal(input.day, WORK_END.hour, WORK_END.minute).getTime();
    const workDay = isWorkingHours(new Date(workStart));
    const firstChunkMs = chunks[0]! * MINUTE;
    if (task.workHoursOnly && (!workDay || Math.max(startMs, workStart) + firstChunkMs > workEnd)) {
      unplace("after_hours");
      continue;
    }
    const taskStartMs = task.workHoursOnly ? Math.max(startMs, workStart) : startMs;
    const taskEndMs = task.workHoursOnly ? Math.min(endMs, workEnd) : endMs;
    const afterMs = task.work ? WORK_BUFFER_MINUTES * MINUTE : bufferMs;

    // Place every chunk (in order, later chunks after earlier ones) or none.
    const added: Array<{ start: number; end: number }> = [];
    let from = taskStartMs;
    for (const chunk of chunks) {
      const lengthMs = chunk * MINUTE;
      const slot = findSlot(from, taskEndMs, lengthMs);
      if (slot === null) break;
      const span = { start: slot, end: slot + lengthMs + afterMs };
      occupied.push(span);
      added.push({ start: slot, end: slot + lengthMs });
      from = span.end;
    }
    if (added.length < chunks.length) {
      // Take the partial chunks back out.
      occupied.splice(occupied.length - added.length, added.length);
      unplace("no_room");
      continue;
    }
    added.forEach((span, index) => {
      placed.push({
        taskId: task.id,
        title: task.title,
        startsAt: new Date(span.start),
        endsAt: new Date(span.end),
        minutes: chunks[index]!,
        source: task.source,
        ...(chunks.length > 1 ? { part: { index: index + 1, of: chunks.length } } : {}),
      });
    });
    tasksPlaced += 1;
  }

  return { placed, unplaced, startAt: window.startAt, dayEnd };
}

/** "Write the spec (1 of 2)" for a chunk, else the title. */
export function partTitle(title: string, part?: { index: number; of: number }): string {
  return part ? `${title} (${part.index} of ${part.of})` : title;
}

/** Plain words for why a task didn't get a slot. */
export function unplacedReasonText(reason: UnplacedReason): string {
  switch (reason) {
    case "limit":
      return "Only six at a time.";
    case "day_over":
      return "No time left in the day.";
    case "after_hours":
      return "Work task, kept for working hours.";
    case "cap":
      return `The day already has ${PLAN_BLOCK_CAP} blocks, your cap.`;
    default:
      return "No gap long enough.";
  }
}

/**
 * Check a set of proposed windows before writing them: inside the day, not
 * overlapping each other or anything busy. Returns an error to show, or null.
 */
export function checkFitWindows(
  blocks: Array<{ startsAt: Date; endsAt: Date }>,
  busy: BusyWindow[],
  day: Date,
): string | null {
  const dayStart = atLocal(day, 0).getTime();
  const nextDay = new Date(day);
  nextDay.setDate(nextDay.getDate() + 1);
  const dayStop = atLocal(nextDay, 0).getTime();
  if (blocks.length === 0) return "Nothing to add.";
  if (blocks.length > FIT_MAX_BLOCKS) return "Too many at once.";
  for (const [index, block] of blocks.entries()) {
    const start = block.startsAt.getTime();
    const end = block.endsAt.getTime();
    if (!(end > start) || Number.isNaN(start) || Number.isNaN(end)) return "Those times don't look right.";
    const minutes = (end - start) / MINUTE;
    if (minutes < FIT_MIN_MINUTES || minutes > FIT_MAX_MINUTES) return "Those times don't look right.";
    if (start < dayStart || end > dayStop) return "Those times are on another day.";
    const others = blocks.filter((_, other) => other !== index);
    const overlaps = [...others, ...busy].some(
      (span) => span.startsAt.getTime() < end && span.endsAt.getTime() > start,
    );
    if (overlaps) return "Your day changed since this was suggested. Look again.";
  }
  return null;
}
