// Green days: one square per day, like a contribution graph.
//
// - A day is made of its habits (the ones due that day) plus one goal block:
//   one sitting of GOAL_BLOCK_MINUTES or more of Dash or a workout (Josh,
//   2027-01-01: the two that slip). Walks don't count, and time tracked for a
//   habit doesn't also count as the goal block.
// - Yesterday can still be filled in today; after that a day is locked.
// - A day turns green at GREEN_SHARE of those, so 4 habits + a goal block is
//   green at 4 of 5. Less than that is a lighter shade, everything is deepest.
// - Past days are judged by the habits you had then, so trimming or adding
//   habits never repaints them. Weekly habits aren't asked of any one day.
// - A finished low day is green: finishing that list counts as a full day.
// - Rest days and trips are neutral, and still turn green when earned.
// - The run forgives a single miss (forgivingStreak) and nothing here ever
//   says a streak was lost.
//
// Pure: no DB, safe in client components. Loader: src/lib/day-score-data.ts.

import { STREAK_GOAL_DAYS, streakDayKey } from "@/lib/app-streak";
import { addDaysTo, forgivingStreak, type StreakSlot } from "@/lib/habits";
import { weekStartOf } from "@/lib/insights/shared";

/** Share of the day's checks that turns it green. A default, not research. */
export const GREEN_SHARE = 0.7;
/** One sitting this long of Dash or a workout counts. A default, not research. */
export const GOAL_BLOCK_MINUTES = 30;
/** A pause this short doesn't split a sitting. */
export const SITTING_GAP_MINUTES = 10;
/** Weeks Today reads for the run, and weeks drawn on the Habits page. */
export const TODAY_WEEKS = 8;
export const YEAR_WEEKS = 53;

const MINUTE = 60_000;

/** 0 nothing · 1 a start · 2 halfway or more · 3 green · 4 everything. */
export type DayLevel = 0 | 1 | 2 | 3 | 4;

/** How many of `total` make the day green. */
export function greenAt(total: number): number {
  // Rounded first: 0.7 * 10 is 7.000000000000001 in floating point.
  return Math.max(1, Math.ceil(Math.round(total * GREEN_SHARE * 1000) / 1000));
}

export function dayLevel(done: number, total: number): DayLevel {
  if (total <= 0 || done <= 0) return 0;
  if (done >= total) return 4;
  const needed = greenAt(total);
  if (done >= needed) return 3;
  return done / needed >= 0.5 ? 2 : 1;
}

/** "2 of 5" plus what's left, for today. */
export function todayLine(done: number, total: number, rest: boolean): string {
  const level = dayLevel(done, total);
  if (level === 4) return "Everything done. Today is as green as it gets.";
  if (level === 3) return "Today is green.";
  if (rest) return "A day off, so nothing is asked. Green still counts.";
  return `${greenAt(total) - done} more ${greenAt(total) - done === 1 ? "turns" : "turn"} today green.`;
}

// ── The goal block ─────────────────────────────────────────────────────────

const WORKOUT = /\b(workout|gym|strength|lifting|weights|intervals|yoga|pilates|swim|swimming|cycling|hike|hiking|jog|jogging|soccer)\b|^\W*(run|running)\b/i;
const NOT_A_WORKOUT = /\b(walk|walking|stretch|stretching)\b/i;

/** Which goal block an entry is part of, or null. Words at the job ("strength review") don't count. */
export function goalBlockKind(entry: { label: string; category?: string | null; project?: string | null }): "dash" | "workout" | null {
  if (/\bdash\b/i.test(`${entry.label} | ${entry.category ?? ""} | ${entry.project ?? ""}`)) return "dash";
  const category = (entry.category ?? "").trim().toLowerCase();
  if (category === "work") return null;
  if (WORKOUT.test(entry.label)) return "workout";
  return category === "exercise" && !NOT_A_WORKOUT.test(entry.label) ? "workout" : null;
}

/** Something that happened at `at` counts if it was written down by the end of the next day. */
export function loggedInTime(at: Date, loggedAt: Date): boolean {
  return streakDayKey(loggedAt) <= streakDayKey(addDaysTo(at, 1));
}

export type GoalSitting = { goalId: string; label: string; startedAt: Date; endedAt: Date };
export type GoalBlock = { label: string; minutes: number };

/** The longest sitting on one goal for each local day it started on. */
export function longestGoalBlocks(sittings: GoalSitting[]): Map<string, GoalBlock> {
  const best = new Map<string, GoalBlock>();
  const open = new Map<string, { start: number; end: number; minutes: number; label: string; day: string }>();
  for (const next of [...sittings].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const start = next.startedAt.getTime();
    const end = next.endedAt.getTime();
    if (!(end > start)) continue;
    const day = streakDayKey(next.startedAt);
    let run = open.get(next.goalId);
    if (run && run.day === day && start - run.end <= SITTING_GAP_MINUTES * MINUTE) {
      // Overlapping entries count a minute once.
      run.minutes += Math.max(0, end - Math.max(start, run.end)) / MINUTE;
      run.end = Math.max(run.end, end);
    } else {
      run = { start, end, minutes: (end - start) / MINUTE, label: next.label, day };
      open.set(next.goalId, run);
    }
    const minutes = Math.floor(run.minutes);
    if (minutes > (best.get(day)?.minutes ?? 0)) best.set(day, { label: run.label, minutes });
  }
  return best;
}

// ── The grid ───────────────────────────────────────────────────────────────

export type HabitCheck = { id: string; title: string; done: boolean };

export type DayCell = {
  key: string;
  state: "day" | "rest" | "future";
  level: DayLevel;
  done: number;
  total: number;
  /** What got done, in words. */
  did: string[];
};

export type DayGrid = {
  /** Monday-first weeks, oldest first, ending with this week. */
  weeks: DayCell[][];
  todayKey: string;
  /** Green days Monday through today. */
  greenThisWeek: number;
  /** Green days in a row; one miss doesn't end it, rest days don't count. */
  run: number;
  best: number;
  greenTotal: number;
};

export function buildDayGrid(input: {
  now: Date;
  weeks: number;
  /** Habits due (or done) per local day. */
  habits: ReadonlyMap<string, HabitCheck[]>;
  goalBlocks: ReadonlyMap<string, GoalBlock>;
  restDays: ReadonlySet<string>;
  /** Low days whose whole list was finished. */
  lowDaysDone: ReadonlySet<string>;
}): DayGrid {
  const todayKey = streakDayKey(input.now);
  const thisMonday = weekStartOf(input.now);
  const weeks = Array.from({ length: input.weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d): DayCell => {
      const key = streakDayKey(addDaysTo(thisMonday, (w - input.weeks + 1) * 7 + d));
      if (key > todayKey) return { key, state: "future", level: 0, done: 0, total: 0, did: [] };
      const habits = input.habits.get(key) ?? [];
      const block = input.goalBlocks.get(key);
      const blockDone = (block?.minutes ?? 0) >= GOAL_BLOCK_MINUTES;
      const did = habits.filter((habit) => habit.done).map((habit) => habit.title);
      if (blockDone) did.push(`${block!.label} ${block!.minutes}m`);
      const total = habits.length + 1;
      const low = input.lowDaysDone.has(key);
      const level = dayLevel(did.length, total);
      return {
        key,
        state: input.restDays.has(key) ? "rest" : "day",
        level: low && level < 3 ? 3 : level,
        done: did.length,
        total,
        did: low ? ["Low day, all of it", ...did] : did,
      };
    }),
  );

  const past = weeks.flat().filter((cell) => cell.state !== "future");
  const streak = forgivingStreak(
    past.map((cell): StreakSlot =>
      cell.level >= 3 ? "hit" : cell.key === todayKey ? "open" : cell.state === "rest" ? "rest" : "miss",
    ),
  );
  return {
    weeks,
    todayKey,
    greenThisWeek: weeks.at(-1)!.filter((cell) => cell.level >= 3).length,
    run: streak.current,
    best: streak.longest,
    greenTotal: past.filter((cell) => cell.level >= 3).length,
  };
}

/** "3 green days this week · 6 in a row". Counts up only. */
export function gridLine(grid: Pick<DayGrid, "greenThisWeek" | "run" | "best" | "greenTotal">): string {
  if (grid.greenTotal === 0) return "Your first green day starts it off.";
  const week = `${grid.greenThisWeek} green ${grid.greenThisWeek === 1 ? "day" : "days"} this week`;
  const good = grid.greenThisWeek >= STREAK_GOAL_DAYS ? ", a good week" : "";
  const run = grid.run >= 2 ? ` · run of ${grid.run}` : "";
  const best = grid.best >= 3 && grid.best > grid.run ? ` · best run ${grid.best}` : "";
  return `${week}${good}${run}${best}`;
}

/** "Tue, Dec 29: 3 of 5 · Stretch, Read, Dash 45m" */
export function cellLine(cell: DayCell): string {
  const date = new Date(`${cell.key}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (cell.done === 0 && cell.did.length === 0) return `${date}: ${cell.state === "rest" ? "day off" : "nothing logged"}`;
  return `${date}: ${cell.done} of ${cell.total} · ${cell.did.join(", ")}`;
}

/** One of a day's checks, as the card shows it. */
export type TodayCheck = {
  key: string;
  title: string;
  done: boolean;
  /** "tick" saves it in one tap; "link" opens where it's done or counted. */
  kind: "tick" | "link";
  href: string;
  detail: string | null;
};
