// Loads green days (rules: src/lib/day-score.ts) for Today, the Habits page,
// Mini Josh's parts and the agent snapshot. Composes services only.

import "server-only";
import {
  GOAL_BLOCK_MINUTES,
  buildDayGrid,
  goalBlockKind,
  loggedInTime,
  longestGoalBlocks,
  type DayCell,
  type DayGrid,
  type GoalSitting,
  type TodayCheck,
} from "@/lib/day-score";
import { streakDayKey } from "@/lib/app-streak";
import { addDaysTo } from "@/lib/habits";
import { weekStartOf } from "@/lib/insights/shared";
import { listHabitDays, listHabits } from "@/lib/services/habits";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listFinishedLowDays, listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";

export type DayScoreView = {
  grid: DayGrid;
  today: DayCell;
  checks: TodayCheck[];
  /** One-tap habits still open yesterday, while that could still change its colour. */
  yesterday: { cell: DayCell; open: TodayCheck[] } | null;
};

async function loadGrid(userId: string, now: Date, weeks: number) {
  const from = addDaysTo(weekStartOf(now), -7 * (weeks - 1));
  const [habitDays, entries, projects, restDays, lowDaysDone] = await Promise.all([
    listHabitDays(userId, from, now),
    listEntriesBetween(userId, { from, to: now }),
    listProjectPickerOptions(userId),
    listRestDays(userId, from),
    listFinishedLowDays(userId, from),
  ]);
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const goalBlocks = longestGoalBlocks(
    entries.flatMap((entry): GoalSitting[] => {
      // A habit's own time is already a check of its own.
      if (entry.habitId || !loggedInTime(entry.startedAt, entry.createdAt)) return [];
      const goalId = goalBlockKind({
        label: entry.label,
        category: entry.category,
        project: entry.projectId ? (projectNames.get(entry.projectId) ?? null) : null,
      });
      return goalId ? [{ goalId, label: entry.label, startedAt: entry.startedAt, endedAt: entry.endedAt ?? now }] : [];
    }),
  );
  return { grid: buildDayGrid({ now, weeks, habits: habitDays, goalBlocks, restDays, lowDaysDone }), habitDays, goalBlocks };
}

/** Green days since `since`. Throws on failure, so a broken read is never saved as "none". */
export async function loadGreenDays(userId: string, since: Date, now: Date): Promise<Set<string>> {
  const spanWeeks = Math.round((weekStartOf(now).getTime() - weekStartOf(since).getTime()) / (7 * 86_400_000)) + 1;
  const { grid } = await loadGrid(userId, now, Math.max(1, spanWeeks));
  const from = streakDayKey(since);
  return new Set(grid.weeks.flat().flatMap((cell) => (cell.level >= 3 && cell.key >= from ? [cell.key] : [])));
}

/** The grid and today's checks. Cosmetic: null on failure or with no habits. */
export async function loadDayScore(userId: string, now: Date, weeks: number): Promise<DayScoreView | null> {
  try {
    const [{ grid, habitDays, goalBlocks }, habits] = await Promise.all([loadGrid(userId, now, weeks), listHabits(userId)]);
    if (habits.length === 0) return null;
    const cells = grid.weeks.flat();
    const today = cells.find((cell) => cell.key === grid.todayKey)!;

    const summaries = new Map(habits.map((habit) => [habit.id, habit]));
    const habitChecks = (key: string) =>
      (habitDays.get(key) ?? []).map((check): TodayCheck => {
        const habit = summaries.get(check.id);
        // Counted and Apple Health habits (steps) can't be done in one tap.
        const oneTap = habit !== undefined && habit.goalUnit !== "count" && !habit.healthMetric;
        return { key: check.id, title: check.title, done: check.done, kind: oneTap ? "tick" : "link", href: "/app/habits", detail: null };
      });

    const block = goalBlocks.get(grid.todayKey);
    const blockDone = (block?.minutes ?? 0) >= GOAL_BLOCK_MINUTES;
    const checks: TodayCheck[] = [
      ...habitChecks(grid.todayKey),
      {
        key: "goal",
        title: blockDone ? block!.label : `${GOAL_BLOCK_MINUTES} min of Dash or a workout`,
        done: blockDone,
        kind: "link",
        href: "/app/time",
        detail: block ? `${block.minutes}m` : null,
      },
    ];

    const yesterdayKey = streakDayKey(addDaysTo(now, -1));
    const cell = cells.find((item) => item.key === yesterdayKey);
    const open = cell && cell.level < 3 ? habitChecks(yesterdayKey).filter((check) => !check.done && check.kind === "tick") : [];
    return { grid, today, checks, yesterday: cell && open.length > 0 ? { cell, open } : null };
  } catch (error) {
    console.error("[day-score] load failed", error);
    return null;
  }
}
