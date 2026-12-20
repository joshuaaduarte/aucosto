// Task dates (when / deadline / repeat) live in the event log: one
// `do.dates_set` event per change, newest per task wins. No column on DoItem.
// Reads degrade to "no dates" so a failure never takes a page down.

import "server-only";

import { requireCan } from "@/lib/auth/can";
import { listEventsForRefs, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import {
  DATES_SET_EVENT,
  NO_DATES,
  foldDateEvents,
  isDayKey,
  normalizeRepeat,
  type TaskDates,
} from "@/lib/do-dates";
import { memoPerRequest } from "@/lib/request-memo";

/** Every task's current dates for a user (one query, folded). */
async function loadDoDatesUncached(userId: string): Promise<Map<string, TaskDates>> {
  requireCan(userId, "do", "read");
  try {
    const events = await listEventsOfTypeSince(userId, DATES_SET_EVENT, new Date(0), { limit: 5000 });
    return foldDateEvents(events);
  } catch (error) {
    console.error("[do] loadDoDates failed", error);
    return new Map();
  }
}

export const loadDoDates = memoPerRequest("loadDoDates", loadDoDatesUncached);

/** Dates for a few tasks (newest event per task wins). */
export async function loadDoDatesFor(userId: string, ids: string[]): Promise<Map<string, TaskDates>> {
  requireCan(userId, "do", "read");
  try {
    const events = await listEventsForRefs(userId, DATES_SET_EVENT, ids);
    return foldDateEvents([...events].reverse());
  } catch (error) {
    console.error("[do] loadDoDatesFor failed", error);
    return new Map();
  }
}

export type TaskDatesPatch = {
  /** undefined keeps the current value, null (or "") clears it. */
  startOn?: string | null;
  dueOn?: string | null;
  repeat?: string | null;
};

function cleanDay(value: string | null | undefined, current: string | null): string | null {
  if (value === undefined) return current;
  if (value === null || value === "") return null;
  if (!isDayKey(value)) throw new Error(`"${value}" is not a date (use YYYY-MM-DD).`);
  return value;
}

function cleanRepeat(value: string | null | undefined, current: string | null): string | null {
  if (value === undefined) return current;
  if (value === null || value.trim() === "") return null;
  const repeat = normalizeRepeat(value);
  if (!repeat) throw new Error(`"${value}" is not a repeat (try "every week" or "every 3 days").`);
  return repeat;
}

/** Merge a patch onto a task's dates without saving (throws on bad input). */
export function mergeDates(current: TaskDates, patch: TaskDatesPatch): TaskDates {
  return {
    startOn: cleanDay(patch.startOn, current.startOn),
    dueOn: cleanDay(patch.dueOn, current.dueOn),
    repeat: cleanRepeat(patch.repeat, current.repeat),
  };
}

/**
 * Set or clear a task's dates. Records one event when anything changed and
 * returns the task's dates after the change.
 */
export async function setDoItemDates(
  userId: string,
  id: string,
  patch: TaskDatesPatch,
  options: { current?: TaskDates; title?: string } = {},
): Promise<TaskDates> {
  requireCan(userId, "do", "write");
  const current = options.current ?? (await loadDoDatesFor(userId, [id])).get(id) ?? NO_DATES;
  const next = mergeDates(current, patch);
  if (
    next.startOn === current.startOn &&
    next.dueOn === current.dueOn &&
    next.repeat === current.repeat
  ) {
    return current;
  }
  await recordEvent({
    userId,
    tool: "do",
    type: DATES_SET_EVENT,
    refId: id,
    meta: { ...next, ...(options.title ? { title: options.title } : {}) },
  });
  return next;
}
