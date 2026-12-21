import { describe, expect, it } from "vitest";
import {
  STARTER_GOALS,
  budgetAddsUp,
  budgetHeadline,
  buildBudgetWeek,
  countedAsFrom,
  goalPlans,
  makeGoalMatcher,
  neediestGoal,
  openSlots,
  parseGoalPlan,
  phoneLine,
  planForWeek,
  type BudgetEntry,
  type GoalPlan,
  type LifeGoal,
} from "@/lib/life-budget";

const goals: LifeGoal[] = [
  { id: "startup", name: "Be a founder", minutes: 700, words: ["acme"] },
  { id: "shape", name: "Get fit", minutes: 280, words: ["walk", "gym", "exercise"] },
  { id: "people", name: "Family and friends", minutes: 600, words: ["sam", "family"] },
];
const plan: GoalPlan = { goals, startsWeek: "2027-01-04" };
// Monday Jan 4 to Sunday Jan 10, 2027.
const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute);
const entry = (label: string, day: number, hour: number, minutes: number, more: Partial<BudgetEntry> = {}): BudgetEntry => ({
  label,
  category: null,
  project: null,
  startedAt: at(day, hour),
  endedAt: new Date(at(day, hour).getTime() + minutes * 60_000),
  ...more,
});
const week = (input: Partial<Parameters<typeof buildBudgetWeek>[0]> = {}) =>
  buildBudgetWeek({ day: at(6, 12), now: at(6, 12), plans: [plan], countedAs: new Map(), entries: [], ...input })!;

describe("what counts", () => {
  const match = makeGoalMatcher(goals);
  it("reads the label, the category and the project", () => {
    expect(match({ label: "Acme: PR reviews" })).toBe("startup");
    expect(match({ label: "Reviews", project: "Acme" })).toBe("startup");
    expect(match({ label: "Morning", category: "exercise" })).toBe("shape");
    expect(match({ label: "Walking the dog" })).toBe("shape");
    expect(match({ label: "Lunch" })).toBeNull();
  });
  it("matches whole words only", () => {
    expect(match({ label: "Sample the parts" })).toBeNull();
    expect(match({ label: "Sidewalk repair" })).toBeNull();
  });
  it("ignores everyday words at work, but not names", () => {
    expect(match({ label: "Walk in + settle at desk", category: "Work" })).toBeNull();
    expect(match({ label: "Acme call", category: "work" })).toBe("startup");
  });
  it("counts a block named after the goal itself", () => {
    expect(match({ label: "Get fit" })).toBe("shape");
  });
  it("an answer beats the words, and auto takes it back", () => {
    const e = (goalId: string | null, day: number) => ({ refId: "lunch", meta: { goalId }, at: at(day, 1) });
    expect(makeGoalMatcher(goals, countedAsFrom([e("people", 1)]))({ label: "Lunch" })).toBe("people");
    expect(makeGoalMatcher(goals, countedAsFrom([e(null, 2), e("people", 1)]))({ label: "Lunch with Sam" })).toBe("people");
    expect(makeGoalMatcher(goals, countedAsFrom([e(null, 2), e("people", 1)]))({ label: "Lunch" })).toBeNull();
    expect(countedAsFrom([e("people", 1), e("auto", 3)]).size).toBe(0);
    // The goal it pointed at is gone: back to the words.
    expect(makeGoalMatcher(goals, new Map([["gym", "gone"]]))({ label: "Gym" })).toBe("shape");
  });
});

describe("plans", () => {
  const save = (startsWeek: string, day: number, minutes = 60) => ({
    refId: startsWeek,
    at: new Date(2026, 11, day),
    meta: { startsWeek, goals: [{ ...goals[0]!, minutes }] },
  });
  it("judges a week by the newest save that had started", () => {
    const plans = goalPlans([save("2026-12-07", 1, 60), save("2027-01-04", 20, 120)]);
    expect(planForWeek(plans, "2026-12-28")!.goals[0]!.minutes).toBe(60);
    expect(planForWeek(plans, "2027-01-04")!.goals[0]!.minutes).toBe(120);
    expect(planForWeek(plans, "2026-11-30")).toBeNull();
  });
  it("drops what it can't read", () => {
    expect(parseGoalPlan(null)).toBeNull();
    expect(parseGoalPlan({ startsWeek: "soon", goals: [] })).toBeNull();
    expect(parseGoalPlan({ startsWeek: "2027-01-04", goals: [{ id: "a", name: "A", minutes: -5 }, 3] })!.goals).toEqual([]);
  });
});

describe("a week", () => {
  it("adds up hours, clips to the week and counts a doubled minute once", () => {
    const view = week({
      entries: [
        entry("Acme", 4, 6, 60),
        entry("Acme huddle", 4, 6, 30),
        // Sunday 11:30 PM to Monday 12:30 AM: half is this week's.
        { ...entry("Acme", 3, 23, 60), startedAt: at(3, 23, 30), endedAt: at(4, 0, 30) },
      ],
    });
    expect(view.goals[0]!.minutes).toBe(90);
    expect(view.goals[0]!.history.at(-1)).toBe(30);
  });
  it("counts a running timer up to now", () => {
    const view = week({ entries: [{ ...entry("Acme", 6, 11, 0), endedAt: null }] });
    expect(view.goals[0]!.minutes).toBe(60);
  });
  it("says what is left and what that is a day", () => {
    const view = week({ entries: [entry("Acme", 4, 6, 200)] });
    expect(view.daysLeft).toBe(5);
    expect(view.goals[0]).toMatchObject({ status: "open", line: "8h 20m to go, about 1h 40m a day" });
    expect(budgetHeadline(view)).toBe("0 of 3 goals funded, 5 days left.");
  });
  it("asks for less with rest days", () => {
    const view = week({ restDays: new Set(["2027-01-08", "2027-01-09", "2027-01-10"]) });
    expect(view.goals[0]!.budgetMinutes).toBe(400);
    // Two working days left, not five.
    expect(view.goals[0]!.line).toBe("6h 40m to go, about 3h 20m a day");
  });
  it("asks nothing in a week that is all rest days", () => {
    const view = week({ restDays: new Set(Array.from({ length: 7 }, (_, i) => `2027-01-${String(4 + i).padStart(2, "0")}`)) });
    expect(view.goals.map((goal) => goal.status)).toEqual(["off", "off", "off"]);
    expect(view.fundedCount).toBe(0);
    expect(budgetHeadline(view)).toContain("A week off");
    expect(neediestGoal(view)).toBeNull();
  });
  it("a finished week is funded or short", () => {
    const view = week({ now: at(12, 9), entries: [entry("Gym", 5, 6, 300), entry("Acme", 5, 12, 100)] });
    expect(view.goals.map((goal) => goal.line)).toEqual(["10h short", "Funded", "Got no tracked time"]);
    expect(budgetHeadline(view)).toBe("1 of 3 goals funded.");
  });
  it("judges nothing before the goals start", () => {
    const view = week({ day: new Date(2026, 11, 23), now: new Date(2026, 11, 23, 12) });
    expect(view.judged).toBe(false);
    expect(view.fundedCount).toBe(0);
    expect(neediestGoal(view)).toBeNull();
    expect(budgetHeadline(view)).toContain("starts Monday, Jan 4");
  });
  it("keeps maybes apart from the hours", () => {
    const view = week({ maybes: [{ label: "Acme", category: null, why: "3 commits", minutes: 80 }] });
    expect(view.goals[0]).toMatchObject({ minutes: 0, maybeMinutes: 80, maybeWhy: "3 commits" });
  });
  it("lists the rest, without sleep", () => {
    const view = week({
      entries: [entry("Drive (est.)", 4, 8, 30), entry("Drive", 5, 8, 20), entry("Night", 5, 0, 300, { category: "sleep" })],
    });
    expect(view.other).toEqual([{ key: "drive", label: "Drive", minutes: 50 }]);
  });
  it("puts phone time beside the biggest goal", () => {
    const view = week({ phone: [{ start: at(5, 20), end: at(5, 22) }], entries: [entry("Acme", 4, 6, 60)] });
    expect(phoneLine(view)).toBe("Watched phone apps got 2h. Be a founder got 1h.");
    expect(phoneLine(week())).toBeNull();
  });
  it("knows the usual activity from the weeks before too", () => {
    const before = { ...entry("Acme (evening)", 4, 6, 60), startedAt: new Date(2026, 11, 29, 6), endedAt: new Date(2026, 11, 29, 9) };
    expect(week({ entries: [before, entry("Acme: reviews", 4, 6, 30)] }).goals[0]!.usual).toBe("Acme");
  });
  it("picks the goal furthest behind", () => {
    const view = week({ entries: [entry("Acme", 4, 6, 200), entry("Gym", 4, 12, 100)] });
    expect(neediestGoal(view)!.id).toBe("people");
    expect(view.goals[2]!.usual).toBeNull();
  });
});

describe("open slots", () => {
  it("offers different days, a weekend one last, around what's planned", () => {
    const slots = openSlots([{ startsAt: at(6, 18), endsAt: at(6, 21) }], at(6, 12));
    expect(slots.map((slot) => slot.startsAt.getDate())).toEqual([7, 8, 9]);
    expect(slots[0]!.startsAt.getHours()).toBe(18);
    expect(slots[2]!.startsAt.getHours()).toBe(8);
    expect(openSlots([], at(6, 12), new Set(["2027-01-07"])).map((slot) => slot.startsAt.getDate())).toEqual([6, 8, 9]);
  });
});

it("says when the hours don't fit a week", () => {
  expect(budgetAddsUp(28 * 60)).toMatchObject({ total: "28h", over: false });
  expect(budgetAddsUp(70 * 60).over).toBe(true);
  expect(budgetAddsUp(STARTER_GOALS.reduce((sum, goal) => sum + goal.minutes, 0)).over).toBe(false);
});
