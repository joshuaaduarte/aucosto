// Habits tick themselves from tracked time: when an entry finishes and its
// name is a habit (src/lib/habit-match.ts), that day's tick is logged. Each
// tick is remembered as one `habit.time_matched` event, so deleting the entry
// (Undo on the day strip, an agent entry taken back) takes the tick with it.
//
// Composes the time, habits and events services only (no prisma). Scheduled
// after the response by services/habit-time-schedule.ts.

import "server-only";
import { habitWindow, matchHabits } from "@/lib/habit-match";
import { findLatestEvent, listEventsForRefs, recordEvent } from "@/lib/services/events";
import { listHabitEntriesBetween, listHabits, logHabitProgress, removeHabitEntryAt } from "@/lib/services/habits";
import { getTimeEntry, linkEntryToHabit } from "@/lib/services/time";

export const HABIT_TIME_MATCHED_EVENT = "habit.time_matched";
export const HABIT_FROM_TIME_NOTE = "From your tracked time";

/** Tick what a finished entry's name says was done. Returns the habits ticked or linked. */
export async function creditHabitsFromEntry(userId: string, entryId: string): Promise<string[]> {
  const entry = await getTimeEntry(userId, entryId);
  // A linked habit is already credited by the timer that carries the link.
  if (!entry?.endedAt || entry.habitId) return [];
  const habits = await listHabits(userId);
  const matches = matchHabits(entry.label, habits);
  if (matches.length === 0) return [];
  // Once per entry: a later edit of its note or times changes nothing here.
  if (await findLatestEvent(userId, HABIT_TIME_MATCHED_EVENT, entryId)) return [];

  const credited: string[] = [];
  for (const match of matches) {
    const habit = habits.find((item) => item.id === match.habitId);
    if (!habit) continue;
    let loggedAt: Date | null = null;
    if (habit.goalUnit === "minutes") {
      // Linked minutes count toward the target by themselves.
      if (!match.whole) continue;
      await linkEntryToHabit(userId, entryId, habit.id);
    } else {
      const window = habitWindow(habit.cadence, entry.endedAt);
      const already = await listHabitEntriesBetween(userId, window);
      if (already.some((item) => item.habitId === habit.id)) continue;
      loggedAt = entry.endedAt;
      await logHabitProgress(userId, habit.id, { quantity: 1, notes: HABIT_FROM_TIME_NOTE, loggedAt });
    }
    await recordEvent({
      userId,
      tool: "habit",
      type: HABIT_TIME_MATCHED_EVENT,
      refId: entryId,
      meta: { habitId: habit.id, title: habit.title, ...(loggedAt ? { loggedAt: loggedAt.toISOString() } : {}) },
    });
    credited.push(habit.id);
  }
  return credited;
}

/** The entry is gone: take back the ticks it gave. Ticks made by hand stay. */
export async function uncreditHabitsFromEntry(userId: string, entryId: string): Promise<number> {
  const events = await listEventsForRefs(userId, HABIT_TIME_MATCHED_EVENT, [entryId]);
  let removed = 0;
  for (const event of events) {
    const meta = (event.meta ?? {}) as { habitId?: unknown; loggedAt?: unknown };
    if (typeof meta.habitId !== "string" || typeof meta.loggedAt !== "string") continue;
    removed += await removeHabitEntryAt(userId, meta.habitId, new Date(meta.loggedAt), HABIT_FROM_TIME_NOTE);
  }
  return removed;
}

/** A deleted entry came back (Undo): put back the ticks uncreditHabitsFromEntry took. */
export async function recreditHabitsFromEntry(userId: string, entryId: string): Promise<number> {
  const events = await listEventsForRefs(userId, HABIT_TIME_MATCHED_EVENT, [entryId]);
  const habits = events.length ? await listHabits(userId) : [];
  let added = 0;
  for (const event of events) {
    const meta = (event.meta ?? {}) as { habitId?: unknown; loggedAt?: unknown };
    if (typeof meta.habitId !== "string" || typeof meta.loggedAt !== "string") continue;
    const habit = habits.find((item) => item.id === meta.habitId);
    if (!habit) continue;
    const loggedAt = new Date(meta.loggedAt);
    // Ticked by hand in between: one tick is enough.
    const already = await listHabitEntriesBetween(userId, habitWindow(habit.cadence, loggedAt));
    if (already.some((item) => item.habitId === habit.id)) continue;
    await logHabitProgress(userId, habit.id, { quantity: 1, notes: HABIT_FROM_TIME_NOTE, loggedAt });
    added += 1;
  }
  return added;
}
