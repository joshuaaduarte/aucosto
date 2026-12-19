import { describe, expect, it } from "vitest";
import { budgetPace, computeMomentum } from "@/lib/projects";

describe("budgetPace", () => {
  it("calls a week far under budget behind, with the numbers", () => {
    // Thursday noon: about half the week gone, 7h budget → ~3h expected.
    const pace = budgetPace({ weekMinutes: 42, budgetMinutes: 420, now: new Date(2026, 11, 17, 12, 0) });
    expect(pace?.behind).toBe(true);
    expect(pace?.line).toMatch(/^Behind: 42m of 7h this week, about 3h/);
  });
  it("is fine on pace, early in the week, or without a budget", () => {
    expect(budgetPace({ weekMinutes: 200, budgetMinutes: 420, now: new Date(2026, 11, 17, 12, 0) })?.behind).toBe(false);
    expect(budgetPace({ weekMinutes: 0, budgetMinutes: 420, now: new Date(2026, 11, 14, 8, 0) })?.behind).toBe(false);
    expect(budgetPace({ weekMinutes: 10, budgetMinutes: null, now: new Date() })).toBeNull();
  });
});

describe("computeMomentum honest mirror", () => {
  it("reads Behind, not Alive, when the last 7 days are under half the budget", () => {
    const momentum = computeMomentum({
      status: "active",
      weekMinutes: 42,
      twoWeekMinutes: 100,
      daysUntilTarget: null,
      budgetUsedFraction: 0.1,
    });
    expect(momentum?.label).toBe("Behind");
    expect(momentum?.level).toBe("slowing");
  });
  it("stays Alive on pace", () => {
    const momentum = computeMomentum({
      status: "active",
      weekMinutes: 300,
      twoWeekMinutes: 600,
      daysUntilTarget: null,
      budgetUsedFraction: 0.7,
    });
    expect(momentum?.level).toBe("alive");
  });
});
