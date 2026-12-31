// Loads the green-day grid (rules: src/lib/day-score.ts) for Today, the
// Habits page and the agent snapshot. Composes services only. Cosmetic: null
// on failure, and null when there is nothing to score.

import "server-only";
import {
  GOAL_BLOCK_MINUTES,
  buildDayGrid,
  longestGoalBlocks,
  type DayCell,
  type DayGrid,
  type GoalSitting,
  type TodayCheck,
} from "@/lib/day-score";
import { streakDayKey } from "@/lib/app-streak";
import { addDaysTo } from "@/lib/habits";
import { weekStartOf } from "@/lib/insights/shared";
import { makeGoalMatcher } from "@/lib/life-budget";
import { getGoalSettings } from "@/lib/services/goals";
import { listHabitDays, listHabits } from "@/lib/services/habits";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listFinishedLowDays, listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";
import { normalizeCategory } from "@/lib/time-categories";

export type DayScoreView = { grid: DayGrid; today: DayCell; checks: TodayCheck[] };

export async function loadDayScore(userId: string, now: Date, weeks: number): Promise<DayScoreView | null> {
  try {
    const from = addDaysTo(weekStartOf(now), -7 * (weeks - 1));
    const [habitDays, habits, { plans, countedAs }, entries, projects, restDays, lowDaysDone] = await Promise.all([
      listHabitDays(userId, from, now),
      listHabits(userId),
      getGoalSettings(userId),
      listEntriesBetween(userId, { from, to: now }),
      listProjectPickerOptions(userId),
      listRestDays(userId, from),
      listFinishedLowDays(userId, from),
    ]);

    // The newest goals name what counts, for past days too.
    const goals = plans[0]?.goals ?? [];
    const match = makeGoalMatcher(goals, countedAs);
    const projectNames = new Map(projects.map((project) => [project.id, project.name]));
    const sittings = entries.flatMap((entry): GoalSitting[] => {
      // A habit's own time is already a check of its own.
      if (entry.habitId || normalizeCategory(entry.category) === "sleep") return [];
      const goalId = match({
        label: entry.label,
        category: entry.category,
        project: entry.projectId ? (projectNames.get(entry.projectId) ?? null) : null,
      });
      return goalId ? [{ goalId, label: entry.label, startedAt: entry.startedAt, endedAt: entry.endedAt ?? now }] : [];
    });
    const goalBlocks = longestGoalBlocks(sittings);
    const hasGoals = goals.length > 0;
    const grid = buildDayGrid({ now, weeks, habits: habitDays, goalBlocks, hasGoals, restDays, lowDaysDone });
    const today = grid.weeks.at(-1)!.find((cell) => cell.key === grid.todayKey)!;
    if (today.total === 0) return null;

    const summaries = new Map(habits.map((habit) => [habit.id, habit]));
    const checks = (habitDays.get(grid.todayKey) ?? []).map((check): TodayCheck => {
      const habit = summaries.get(check.id);
      // Counted and Apple Health habits (10,000 steps) can't be done in one tap.
      const oneTap = habit !== undefined && habit.goalUnit !== "count" && !habit.healthMetric;
      return {
        key: check.id,
        title: check.title,
        done: check.done,
        kind: oneTap ? "tick" : "link",
        href: "/app/habits",
        detail: null,
      };
    });
    if (hasGoals) {
      const block = goalBlocks.get(streakDayKey(now));
      const done = (block?.minutes ?? 0) >= GOAL_BLOCK_MINUTES;
      checks.push({
        key: "goal",
        title: done ? block!.label : `${GOAL_BLOCK_MINUTES} min on a goal`,
        done,
        kind: "link",
        href: "/app/goals",
        detail: block ? `${block.minutes}m` : null,
      });
    }
    return { grid, today, checks };
  } catch (error) {
    console.error("[day-score] load failed", error);
    return null;
  }
}
