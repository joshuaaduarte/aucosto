// Read paths: list habits with derived summaries, suggestion ordering, and
// the habit-as-task view consumed by the Do tool.

import "server-only";

import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import {
  type HabitSummary,
  type HabitTaskSummary,
  compareHabitDisplayOrder,
  habitDays,
  resolveHabitTaskLane,
  summarizeHabit,
} from "./derive";
import { loggedInTime } from "@/lib/day-score";
import { HEALTH_NOTE, listHabitPreferences } from "./preferences";
import { listRestDays } from "@/lib/services/streaks";
import { impliedHealthMetric } from "@/lib/health-habits";
import { memoPerRequest } from "@/lib/request-memo";

async function listHabitsUncached(
  userId: string,
  options: { includeArchived?: boolean } = {},
): Promise<HabitSummary[]> {
  requireCan(userId, "habit", "read");
  const habits = await prisma.habit.findMany({
    where: {
      userId,
      ...(options.includeArchived ? {} : { archivedAt: null }),
    },
    include: {
      entries: true,
      timeEntries: {
        where: { endedAt: { not: null } },
      },
    },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
  });
  const now = new Date();
  const since = new Date(now);
  since.setDate(since.getDate() - 60);
  const [prefs, restDays] = await Promise.all([
    listHabitPreferences(userId),
    listRestDays(userId, since),
  ]);
  return habits
    .map((habit) => {
      const summary = summarizeHabit(habit, now, restDays);
      const pref = prefs.get(habit.id);
      return pref
        ? { ...summary, healthMetric: pref.healthMetric, focus: pref.focus, cue: pref.cue }
        : { ...summary, healthMetric: impliedHealthMetric(habit.title) };
    })
    .sort((a, b) => compareHabitDisplayOrder(a, b, now));
}

export const listHabits = memoPerRequest("listHabits", listHabitsUncached);

export async function listSuggestedHabits(
  userId: string,
  options: { limit?: number } = {},
): Promise<HabitSummary[]> {
  const habits = await listHabits(userId);
  return habits
    .filter((habit) => !habit.archivedAt)
    .sort((a, b) => {
      const displayOrder = compareHabitDisplayOrder(a, b, new Date());
      if (displayOrder !== 0) return displayOrder;
      if (a.keptAliveStreak !== b.keptAliveStreak) return b.keptAliveStreak - a.keptAliveStreak;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    })
    .slice(0, options.limit ?? 4);
}

export async function listHabitTaskItems(
  userId: string,
  options: { limit?: number } = {},
): Promise<HabitTaskSummary[]> {
  const habits = await listHabits(userId);
  return habits
    .map((habit) => {
      const taskLane = resolveHabitTaskLane(habit);
      return taskLane ? { ...habit, taskLane } : null;
    })
    .filter((habit): habit is HabitTaskSummary => Boolean(habit))
    .sort((a, b) => {
      if (a.taskLane !== b.taskLane) return a.taskLane === "today" ? -1 : 1;
      if (a.dueToday !== b.dueToday) return a.dueToday ? -1 : 1;
      if ((a.reminderTime ?? "") !== (b.reminderTime ?? "")) {
        return (a.reminderTime ?? "").localeCompare(b.reminderTime ?? "");
      }
      if (a.keptAliveStreak !== b.keptAliveStreak) return b.keptAliveStreak - a.keptAliveStreak;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    })
    .slice(0, options.limit ?? 100);
}

/** Habit entries in [from, to) — powers insights consistency charts. */
export async function listHabitEntriesBetween(
  userId: string,
  range: { from: Date; to: Date },
): Promise<Array<{ habitId: string; loggedAt: Date }>> {
  requireCan(userId, "habit", "read");
  return prisma.habitEntry.findMany({
    where: { userId, loggedAt: { gte: range.from, lt: range.to } },
    select: { habitId: true, loggedAt: true },
    orderBy: { loggedAt: "asc" },
  });
}

/**
 * Habits due and done per local day since `from` (rules: habitDays). Archived
 * habits are included for the days they were live; "Later" ones are not. A
 * check-in written down later than the next day doesn't count (loggedInTime),
 * except Apple Health's, which arrive whenever the phone syncs.
 */
export async function listHabitDays(userId: string, from: Date, now: Date) {
  requireCan(userId, "habit", "read");
  const [habits, prefs] = await Promise.all([
    prisma.habit.findMany({
      where: { userId, OR: [{ archivedAt: null }, { archivedAt: { gte: from } }] },
      include: {
        entries: { where: { loggedAt: { gte: from } } },
        timeEntries: { where: { endedAt: { not: null }, startedAt: { gte: from } } },
      },
      orderBy: { createdAt: "asc" },
    }),
    listHabitPreferences(userId),
  ]);
  return habitDays(
    habits
      .filter((habit) => prefs.get(habit.id)?.focus !== "later")
      .map((habit) => ({
        ...habit,
        entries: habit.entries.filter((entry) => entry.notes === HEALTH_NOTE || loggedInTime(entry.loggedAt, entry.createdAt)),
        timeEntries: habit.timeEntries.filter((entry) => loggedInTime(entry.startedAt, entry.createdAt)),
      })),
    from,
    now,
  );
}
