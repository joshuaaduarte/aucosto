import { describe, expect, it } from "vitest";
import { computeBriefing, computeSignals, type SignalFacts } from "@/lib/assistant-signals";
import { impliedHealthMetric } from "@/lib/health-habits";
import { deriveTrips } from "@/lib/motion-trips";
import { budgetPace } from "@/lib/projects";

describe("budgetPace on days off", () => {
  // Friday noon, week of Monday Dec 21.
  const now = new Date(2026, 11, 25, 12);
  const week = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];
  it("asks for less, and never says behind for days off", () => {
    expect(budgetPace({ weekMinutes: 0, budgetMinutes: 420, now })?.behind).toBe(true);
    expect(budgetPace({ weekMinutes: 0, budgetMinutes: 420, now, restDays: new Set(week.slice(1)) })).toEqual({
      line: "0m of 1h this week",
      behind: false,
      expectedMinutes: 60,
    });
    expect(budgetPace({ weekMinutes: 0, budgetMinutes: 420, now, restDays: new Set(week) })?.line).toBe("A week off");
  });
});

describe("signals on a day off", () => {
  const facts = (restDay: boolean): SignalFacts => ({
    today: {
      restDay,
      wokeUpAt: null,
      calendar: { items: [], totalScheduledMinutes: 0 },
      time: { runningTimer: null, totalTrackedMinutes: 0 },
      tasks: { open: [{ title: "Ship it", lane: "today" }] },
      habits: { items: [{ name: "Run", done: false, streak: 0, scheduledToday: true }] },
      projects: [{ name: "Move", momentum: "stalled", openTaskCount: 2 }],
    },
    yesterday: { habitsCompleted: 0, habitsTotal: 5 },
    finance: { visible: false },
  });
  it("has nothing to recover or catch up on", () => {
    const signals = computeSignals(facts(true), 13 * 60);
    expect(signals).toMatchObject({ habitRecovery: false, needsPlan: false, driftRisk: "low", stalledProjects: [], unfinishedPriority: false });
    const day = facts(true).today;
    const briefing = computeBriefing(
      { today: { ...day, calendar: { nextEvent: null }, time: { runningTimer: null } } },
      signals,
      13,
      5,
    );
    expect(briefing.currentState).toBe("rest_day_midday");
    expect(briefing.suggestedFocus).toEqual(["It's a day off: nothing here needs doing today"]);
    expect(briefing.morningMessageInputs.tone).toBe("gentle_nudge");
    expect(briefing.morningMessageInputs).toMatchObject({ prioritySeeds: [], prioritySeedLabels: [], reminderSeeds: [] });
    expect(computeSignals(facts(false), 13 * 60)).toMatchObject({ habitRecovery: true, unfinishedPriority: true });
  });
});

describe("walks on a trip", () => {
  it("aren't Arlo's", () => {
    const day = (time: string) => new Date(`2026-12-24T${time}:00`);
    const walk = [{ start: day("08:00"), end: day("08:20"), activity: "walking" as const, confidence: 2 as const }];
    const label = (away: boolean) => deriveTrips(walk, day("12:00"), [], () => away)[0]?.label;
    expect(label(false)).toBe("Walk Arlo");
    expect(label(true)).toBe("Walk");
  });
});

describe("impliedHealthMetric", () => {
  it("only takes a habit plainly named after the measure", () => {
    expect(["👟 10,000 steps", "Weigh-in", "Meditate", "10k steps"].map(impliedHealthMetric)).toEqual(["steps", "weighIn", "mindfulMinutes", "steps"]);
    expect(["🏃 Run", "Plan next steps", "Prepare for Tomorrow", "Stretch"].map(impliedHealthMetric)).toEqual([null, null, null, null]);
  });
});
