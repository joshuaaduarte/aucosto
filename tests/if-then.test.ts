import { describe, expect, it } from "vitest";
import {
  IF_THEN_ANSWERED_EVENT,
  IF_THEN_SET_EVENT,
  ifThenFromEvents,
  phonePlanNow,
  plansForToday,
  type IfThenEvent,
  type IfThenTrigger,
} from "@/lib/if-then";

const at = (n: number) => new Date(2027, 0, 5, 8, n);
const set = (goal: string, trigger: string, then: string, n = 0): IfThenEvent => ({
  type: IF_THEN_SET_EVENT, refId: goal, meta: { trigger, then }, at: at(n),
});
const answer = (goal: string, meta: object, n: number): IfThenEvent => ({
  type: IF_THEN_ANSWERED_EVENT, refId: goal, meta, at: at(n),
});
const DAY = "2027-01-07"; // Thursday
const goals = [{ id: "dash", name: "Dash", minutes: 0, budgetMinutes: 600 }];
const today = (trigger: IfThenTrigger, over: Partial<Parameters<typeof plansForToday>[0]> = {}) =>
  plansForToday({
    state: ifThenFromEvents([set("dash", trigger, "do one block")]),
    goals,
    day: DAY,
    now: new Date(2027, 0, 7, 9),
    sleepMinutes: 480,
    traveling: false,
    resting: false,
    ...over,
  }).length;

describe("saved plans", () => {
  it("keeps the newest per goal, and an empty one removes it", () => {
    const events = [set("dash", "phone", "put it in the drawer", 2), set("dash", "travel", "write for 10 minutes", 1)];
    expect(ifThenFromEvents(events).plans.get("dash")).toMatchObject({ trigger: "phone", then: "put it in the drawer" });
    expect(ifThenFromEvents([...events, set("dash", "phone", " ", 3)]).plans.size).toBe(0);
    expect(ifThenFromEvents([set("dash", "made up", "x")]).plans.size).toBe(0);
  });

  it("counts the times it was done once a day, and Undo takes it back", () => {
    const events = [
      set("dash", "phone", "stop"),
      answer("dash", { day: "2027-01-05", did: true }, 1),
      answer("dash", { day: "2027-01-05", did: true }, 2),
      answer("dash", { day: "2027-01-06", did: false }, 3),
      answer("dash", { day: DAY, did: true }, 4),
    ];
    expect(ifThenFromEvents(events).plans.get("dash")!.used).toBe(2);
    const undone = ifThenFromEvents([...events, answer("dash", { day: DAY, did: true, undone: true }, 5)]);
    expect(undone.plans.get("dash")!.used).toBe(1);
    expect(undone.answered.has(`dash|${DAY}`)).toBe(false);
  });
});

describe("when a plan speaks up on Today", () => {
  it("speaks only when its own thing happened", () => {
    expect(today("short_sleep", { sleepMinutes: 330 })).toBe(1);
    expect(today("short_sleep", { sleepMinutes: 360 })).toBe(0);
    expect(today("short_sleep", { sleepMinutes: null })).toBe(0);
    expect(today("travel", { traveling: true, resting: true })).toBe(1);
    expect(today("travel")).toBe(0);
    expect(today("quiet")).toBe(1);
    expect(today("quiet", { now: new Date(2027, 0, 6, 9) })).toBe(0);
    expect(today("quiet", { goals: [{ ...goals[0]!, minutes: 25 }] })).toBe(0);
    expect(today("phone")).toBe(0);
  });

  it("leaves days off alone and stays gone once answered", () => {
    expect(today("short_sleep", { sleepMinutes: 300, resting: true })).toBe(0);
    expect(today("quiet", { traveling: true })).toBe(0);
    const state = ifThenFromEvents([set("dash", "quiet", "x"), answer("dash", { day: DAY, did: false }, 1)]);
    expect(today("quiet", { state })).toBe(0);
    expect(today("quiet", { state, day: "2027-01-08", now: new Date(2027, 0, 8, 9) })).toBe(1);
  });
});

describe("the pause screen", () => {
  it("shows the plan of the goal whose time it is", () => {
    const state = ifThenFromEvents([set("dash", "phone", "close it"), set("shape", "travel", "walk")]);
    expect(phonePlanNow(state, [null, "dash"])?.then).toBe("close it");
    expect(phonePlanNow(state, ["shape", null])).toBeNull();
    expect(phonePlanNow(state, [])).toBeNull();
  });
});
