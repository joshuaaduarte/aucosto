// "Fit my tasks": Today tasks that have no time yet get a proposed slot in
// the day's open time. Pure and deterministic: the caller passes the tasks,
// the busy windows and the clock; nothing here reads the DB. The service
// (src/lib/services/task-fit.ts) gathers inputs and writes the blocks.
// Tested in tests/task-fit.test.ts.

import { isWorkingHours } from "./phone-nudges";

export const FIT_DEFAULT_MINUTES = 30;
export const FIT_MIN_MINUTES = 10;
export const FIT_MAX_MINUTES = 120;
export const FIT_MAX_TASKS = 6;
export const FIT_BUFFER_MINUTES = 5;
/** Local wall-clock bounds of the day the planner fills. */
export const FIT_DAY_END = { hour: 20, minute: 30 };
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
};

export type FitCandidate = FitTask & {
  lane: string;
  /** Lane after task dates are applied (a task whose day has come reads as today). */
  effectiveLane?: string | null;
  status: string;
};

export type BusyWindow = { startsAt: Date; endsAt: Date };

export type FitDurationSource = "estimate" | "history" | "default";

export type PlacedTask = {
  taskId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
  source: FitDurationSource;
};

export type UnplacedReason = "no_room" | "day_over" | "limit" | "after_hours";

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

/** The task's own estimate, else its usual length, else 30 min; 10–120. */
export function fitMinutes(
  estimatedMinutes: number | null,
  usualMinutes: number | null,
): { minutes: number; source: FitDurationSource } {
  const pick =
    estimatedMinutes && estimatedMinutes > 0
      ? { minutes: estimatedMinutes, source: "estimate" as const }
      : usualMinutes && usualMinutes > 0
        ? { minutes: usualMinutes, source: "history" as const }
        : { minutes: FIT_DEFAULT_MINUTES, source: "default" as const };
  return {
    minutes: Math.min(FIT_MAX_MINUTES, Math.max(FIT_MIN_MINUTES, Math.round(pick.minutes))),
    source: pick.source,
  };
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
 * Busy windows (planned blocks, tracked and running time) get a five-minute
 * buffer after them, and so does each placed task. Nothing already planned
 * moves; drafts never overlap. At most six tasks are placed.
 */
export function fitTasksIntoDay(input: {
  tasks: Array<FitTask & { minutes: number; source: FitDurationSource }>;
  busy: BusyWindow[];
  day: Date;
  now: Date;
  dayEnd?: Date;
  maxTasks?: number;
  bufferMinutes?: number;
}): FitResult {
  const window = fitWindow(input.day, input.now);
  const dayEnd = input.dayEnd ?? window.dayEnd;
  const maxTasks = input.maxTasks ?? FIT_MAX_TASKS;
  const bufferMs = (input.bufferMinutes ?? FIT_BUFFER_MINUTES) * MINUTE;
  const placed: PlacedTask[] = [];
  const unplaced: UnplacedTask[] = [];

  // Occupied spans in ms, each extended by the buffer after it.
  const occupied = input.busy
    .filter((span) => span.endsAt > span.startsAt)
    .map((span) => ({ start: span.startsAt.getTime(), end: span.endsAt.getTime() + bufferMs }));

  const startMs = window.startAt?.getTime() ?? null;
  const endMs = dayEnd.getTime();

  for (const task of input.tasks) {
    if (placed.length >= maxTasks) {
      unplaced.push({ taskId: task.id, title: task.title, minutes: task.minutes, reason: "limit" });
      continue;
    }
    if (startMs === null || startMs >= endMs) {
      unplaced.push({ taskId: task.id, title: task.title, minutes: task.minutes, reason: "day_over" });
      continue;
    }
    const lengthMs = task.minutes * MINUTE;
    // Work tasks not due yet only go inside working hours: start no earlier
    // than 8:00 and end by 17:30 on a weekday.
    const workStart = atLocal(input.day, WORK_START.hour, WORK_START.minute).getTime();
    const workEnd = atLocal(input.day, WORK_END.hour, WORK_END.minute).getTime();
    const workDay = isWorkingHours(new Date(workStart));
    if (task.workHoursOnly && (!workDay || Math.max(startMs, workStart) + lengthMs > workEnd)) {
      unplaced.push({ taskId: task.id, title: task.title, minutes: task.minutes, reason: "after_hours" });
      continue;
    }
    const taskStartMs = task.workHoursOnly ? Math.max(startMs, workStart) : startMs;
    const taskEndMs = task.workHoursOnly ? Math.min(endMs, workEnd) : endMs;
    const candidates = [
      taskStartMs,
      ...occupied.map((span) => roundUpTo5(span.end)).filter((at) => at > taskStartMs),
    ].sort((a, b) => a - b);
    let slot: number | null = null;
    for (const at of candidates) {
      const end = at + lengthMs;
      if (end > taskEndMs) break;
      const clash = occupied.some((span) => span.start < end && span.end > at);
      if (!clash) {
        slot = at;
        break;
      }
    }
    if (slot === null) {
      unplaced.push({ taskId: task.id, title: task.title, minutes: task.minutes, reason: "no_room" });
      continue;
    }
    placed.push({
      taskId: task.id,
      title: task.title,
      startsAt: new Date(slot),
      endsAt: new Date(slot + lengthMs),
      minutes: task.minutes,
      source: task.source,
    });
    occupied.push({ start: slot, end: slot + lengthMs + bufferMs });
  }

  return { placed, unplaced, startAt: window.startAt, dayEnd };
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
  if (blocks.length > FIT_MAX_TASKS) return "Only six at a time.";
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
