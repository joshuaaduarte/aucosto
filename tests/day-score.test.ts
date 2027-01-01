import { describe, expect, it } from "vitest";
import {
  buildDayGrid, cellLine, dayLevel, greenAt, gridLine, goalBlockKind, loggedInTime, longestGoalBlocks, todayLine, type GoalBlock, type HabitCheck,
} from "@/lib/day-score";

// Thursday
const now = new Date(2026, 11, 31, 20, 0);
const at = (h: number, m = 0) => new Date(2026, 11, 31, h, m);
const habits = (done: number, total = 4): HabitCheck[] =>
  Array.from({ length: total }, (_, i) => ({ id: `h${i}`, title: `Habit ${i}`, done: i < done }));
const block: GoalBlock = { label: "Dash", minutes: 45 };
const grid = (over: Partial<Parameters<typeof buildDayGrid>[0]> = {}) =>
  buildDayGrid({
    now, weeks: 2, habits: new Map(), goalBlocks: new Map(), restDays: new Set(), lowDaysDone: new Set(), ...over,
  });
const day = (g: ReturnType<typeof grid>, key: string) => g.weeks.flat().find((c) => c.key === key)!;

describe("green line", () => {
  it("is 70% rounded up: 4 of 5, 3 of 4, 7 of 10", () => {
    expect([5, 4, 10, 1].map(greenAt)).toEqual([4, 3, 7, 1]);
  });
  it("shades from a start to everything", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => dayLevel(n, 5))).toEqual([0, 1, 2, 2, 3, 4]);
    expect(dayLevel(0, 0)).toBe(0);
  });
  it("says what is left, and asks nothing on a day off", () => {
    expect(todayLine(2, 5, false)).toBe("2 more turn today green.");
    expect(todayLine(3, 5, false)).toBe("1 more turns today green.");
    expect(todayLine(4, 5, true)).toBe("Today is green.");
    expect(todayLine(1, 5, true)).toContain("nothing is asked");
  });
});

describe("goal block", () => {
  const sit = (goalId: string, from: Date, to: Date, label = goalId) => ({ goalId, label, startedAt: from, endedAt: to });
  it("joins a sitting across a short pause, not across the day or two goals", () => {
    expect(longestGoalBlocks([sit("dash", at(6), at(6, 20)), sit("dash", at(6, 25), at(6, 40))]).get("2026-12-31")?.minutes).toBe(35);
    expect(longestGoalBlocks([sit("dash", at(6), at(6, 20)), sit("dash", at(9), at(9, 15))]).get("2026-12-31")?.minutes).toBe(20);
    expect(longestGoalBlocks([sit("dash", at(6), at(6, 20)), sit("gym", at(6, 20), at(6, 40))]).get("2026-12-31")?.minutes).toBe(20);
  });
  it("is Dash or a workout: not a walk, a stretch or a word at the job", () => {
    const kind = (label: string, category: string | null = null) => goalBlockKind({ label, category });
    expect(["Dash", "Dash huddle with Troy", "Workout: mobility + strength A", "🏃 Run"].map((l) => kind(l))).toEqual(["dash", "dash", "workout", "workout"]);
    expect([kind("Walk Arlo", "exercise"), kind("Stretch", "exercise"), kind("Strength review", "work"), kind("Dashboard fixes"), kind("Dinner with Ana")]).toEqual([null, null, null, null, null]);
    expect(goalBlockKind({ label: "PR reviews", category: "work", project: "Dash" })).toBe("dash");
  });
  it("takes yesterday until tonight, then locks", () => {
    expect(loggedInTime(new Date(2026, 11, 30, 12), new Date(2026, 11, 31, 23, 50))).toBe(true);
    expect(loggedInTime(new Date(2026, 11, 29, 12), new Date(2026, 11, 31, 0, 5))).toBe(false);
  });
  it("counts an overlapping minute once", () => {
    expect(longestGoalBlocks([sit("dash", at(6), at(6, 20)), sit("dash", at(6, 10), at(6, 25))]).get("2026-12-31")?.minutes).toBe(25);
  });
});

describe("the wall", () => {
  it("needs 30 minutes, and counts the block as one of five", () => {
    const key = "2026-12-30";
    expect(day(grid({ habits: new Map([[key, habits(3)]]), goalBlocks: new Map([[key, block]]) }), key)).toMatchObject({ done: 4, total: 5, level: 3 });
    expect(day(grid({ habits: new Map([[key, habits(3)]]), goalBlocks: new Map([[key, { label: "Dash", minutes: 29 }]]) }), key).level).toBe(2);
  });
  it("turns a finished low day green and hides what is still to come", () => {
    const g = grid({ lowDaysDone: new Set(["2026-12-29"]) });
    expect(day(g, "2026-12-29").level).toBe(3);
    expect(day(g, "2027-01-01").state).toBe("future");
  });
  it("forgives one miss and skips rest days in the run", () => {
    const green = (...keys: string[]) => new Map(keys.map((k) => [k, habits(4)]));
    const g = grid({ habits: green("2026-12-26", "2026-12-27", "2026-12-29", "2026-12-30") });
    expect(g).toMatchObject({ run: 4, greenThisWeek: 2 });
    expect(grid({ habits: green("2026-12-26", "2026-12-27", "2026-12-30") }).run).toBe(1);
    expect(grid({ habits: green("2026-12-26", "2026-12-27", "2026-12-30"), restDays: new Set(["2026-12-28", "2026-12-29"]) }).run).toBe(3);
  });
  it("never counts today against the run", () => {
    expect(grid({ habits: new Map([["2026-12-29", habits(4)], ["2026-12-30", habits(4)]]) }).run).toBe(2);
  });
  it("talks in counts, never in losses", () => {
    expect(gridLine({ greenTotal: 0, greenThisWeek: 0, run: 0, best: 0 })).toBe("Your first green day starts it off.");
    expect(gridLine({ greenTotal: 9, greenThisWeek: 5, run: 2, best: 6 })).toBe("5 green days this week, a good week · run of 2 · best run 6");
    expect(cellLine(day(grid(), "2026-12-30"))).toBe("Wed, Dec 30: nothing logged");
  });
});
