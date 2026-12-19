import { describe, expect, it } from "vitest";
import {
  deriveMiniMe,
  expectedSteps,
  isTeethHabitTitle,
  levelFor,
  missedTwiceInARow,
  pointsFromRows,
  rotScore,
  stageFromScore,
  type MiniMeInput,
} from "@/lib/mini-me";
import { characterLook, roomLook } from "@/lib/mini-me-look";

function input(over: Partial<MiniMeInput> = {}): MiniMeInput {
  return {
    now: new Date(2026, 11, 19, 15, 0),
    phone: { minutes: 20, lateMinutes: 0, topApp: "Instagram" },
    trackedMinutesToday: 0,
    tasksDoneToday: 0,
    sleepMinutes: 7 * 60 + 30,
    stepsToday: 6000,
    workoutToday: false,
    meals: { today: 2, lastAt: new Date(2026, 11, 19, 13, 0), everLogged: true },
    teeth: { habitId: "h1", doneToday: true },
    habitsMissedTwice: [],
    moneyWaiting: 0,
    lowDay: false,
    points: 0,
    ...over,
  };
}

describe("rot stage", () => {
  it("cuts at 30, 75, 120 and 180", () => {
    expect(stageFromScore(0)).toBe(0);
    expect(stageFromScore(30)).toBe(1);
    expect(stageFromScore(75)).toBe(2);
    expect(stageFromScore(120)).toBe(3);
    expect(stageFromScore(180)).toBe(4);
    expect(stageFromScore(500)).toBe(4);
    expect(stageFromScore(52.5)).toBeCloseTo(1.5);
  });

  it("late minutes count double and real work pulls him back", () => {
    expect(rotScore({ phone: { minutes: 60, lateMinutes: 20, topApp: null }, trackedMinutesToday: 40, tasksDoneToday: 2 })).toBe(
      60 + 20 - 20 - 10,
    );
    expect(rotScore({ phone: { minutes: 10, lateMinutes: 0, topApp: null }, trackedMinutesToday: 120, tasksDoneToday: 0 })).toBe(0);
  });
});

describe("deriveMiniMe", () => {
  it("a good day has nothing slipping and he stays Fresh", () => {
    const view = deriveMiniMe(input());
    expect(view.slipping).toBe(0);
    expect(view.stageName).toBe("Fresh");
    expect(view.slips).toEqual({ tired: 0, teeth: 0, hungry: 0, stiff: 0, money: 0, habitsMissed: 0 });
    expect(view.fix).toBeNull();
  });

  it("each slip shows its own sign and nudges the stage a little", () => {
    const view = deriveMiniMe(
      input({
        sleepMinutes: 5 * 60,
        stepsToday: 800,
        meals: { today: 1, lastAt: new Date(2026, 11, 19, 7, 0), everLogged: true },
        teeth: { habitId: "h1", doneToday: false },
        habitsMissedTwice: ["Stretch"],
        moneyWaiting: 6,
      }),
    );
    expect(view.slips.tired).toBe(1);
    expect(view.slips.stiff).toBe(1);
    expect(view.slips.hungry).toBe(1);
    expect(view.slips.teeth).toBe(1);
    expect(view.slips.habitsMissed).toBe(1);
    expect(view.slips.money).toBe(1);
    expect(view.slipping).toBe(6);
    expect(view.stage).toBeCloseTo(20 / 30 + 6 * 0.25);
    expect(view.fact).toBe("Sleep: 5h last night. 5 more below.");
  });

  it("phone time leads the fact when it is slipping", () => {
    const view = deriveMiniMe(input({ phone: { minutes: 140, lateMinutes: 0, topApp: "Instagram" } }));
    expect(view.vitals[0]?.status).toBe("slipping");
    expect(view.fact).toMatch(/^Phone: 2h 20m on watched apps, most on Instagram/);
    expect(view.fix).toEqual({ kind: "action", label: "Start 25 min of focus", action: "start_focus" });
  });

  it("food and teeth don't count until they are set up", () => {
    const view = deriveMiniMe(
      input({ meals: { today: 0, lastAt: null, everLogged: false }, teeth: null }),
    );
    expect(view.vitals.find((v) => v.key === "food")?.status).toBe("setup");
    expect(view.vitals.find((v) => v.key === "teeth")?.status).toBe("setup");
    expect(view.slips.hungry).toBe(0);
    expect(view.slips.teeth).toBe(0);
  });

  it("a low day pauses food and money and lowers the step bar", () => {
    const view = deriveMiniMe(
      input({
        lowDay: true,
        stepsToday: 1500,
        meals: { today: 0, lastAt: null, everLogged: true },
        moneyWaiting: 4,
      }),
    );
    expect(view.vitals.find((v) => v.key === "food")?.status).toBe("paused");
    expect(view.vitals.find((v) => v.key === "money")?.status).toBe("paused");
    expect(view.vitals.find((v) => v.key === "move")?.status).toBe("ok");
    expect(view.slipping).toBe(0);
  });

  it("hides money when it isn't visible and says so when the phone sent nothing", () => {
    const view = deriveMiniMe(input({ moneyWaiting: null, phone: null }));
    expect(view.vitals.some((v) => v.key === "money")).toBe(false);
    expect(view.vitals[0]?.status).toBe("unknown");
    expect(view.fact).toBe("Nothing slipping that he can see yet.");
  });

  it("doesn't ask about teeth or steps too early in the morning", () => {
    const view = deriveMiniMe(
      input({ now: new Date(2026, 11, 19, 8, 0), stepsToday: 0, teeth: { habitId: "h1", doneToday: false } }),
    );
    expect(view.vitals.find((v) => v.key === "teeth")?.status).toBe("ok");
    expect(view.vitals.find((v) => v.key === "move")?.status).toBe("ok");
  });

  it("unlocks follow the level, and the hoodie the Skydio start day", () => {
    expect(deriveMiniMe(input({ points: 0 })).unlocks).toEqual({
      lamp: false, arlo: false, bed: false, shoes: false, poster: false, hoodie: false,
    });
    const later = deriveMiniMe(input({ points: 2100, now: new Date(2027, 0, 12, 9, 0) }));
    expect(later.level.level).toBe(7);
    expect(later.unlocks).toEqual({ lamp: true, arlo: true, bed: true, shoes: true, poster: true, hoodie: true });
  });
});

describe("levels and points", () => {
  it("levels grow and never need negative points", () => {
    expect(levelFor(0)).toMatchObject({ level: 1, into: 0, span: 100, toNext: 100 });
    expect(levelFor(99).level).toBe(1);
    expect(levelFor(100).level).toBe(2);
    expect(levelFor(650)).toMatchObject({ level: 4, into: 50, span: 400 });
  });

  it("counts only things done, ten points each", () => {
    expect(pointsFromRows([{ type: "habit.logged" }, { type: "do.completed" }, { type: "do.created" }])).toBe(20);
  });
});

describe("helpers", () => {
  it("only a second miss in a row counts, and today never does", () => {
    const day = (dateKey: string, completed: boolean, due = true) => ({ dateKey, completed, due, keptAlive: false });
    expect(missedTwiceInARow([day("2026-12-17", false), day("2026-12-18", false), day("2026-12-19", false)], "2026-12-19")).toBe(true);
    expect(missedTwiceInARow([day("2026-12-17", true), day("2026-12-18", false), day("2026-12-19", false)], "2026-12-19")).toBe(false);
    expect(missedTwiceInARow([day("2026-12-16", false), day("2026-12-17", false, false), day("2026-12-18", false)], "2026-12-19")).toBe(true);
  });

  it("finds the teeth habit by name", () => {
    expect(isTeethHabitTitle("🪥 Brush teeth")).toBe(true);
    expect(isTeethHabitTitle("Brush and floss")).toBe(true);
    expect(isTeethHabitTitle("Stretch")).toBe(false);
  });

  it("expects steps through the day", () => {
    expect(expectedSteps(7, false)).toBe(0);
    expect(expectedSteps(20, false)).toBe(7000);
    expect(expectedSteps(20, true)).toBe(3000);
  });

  it("look numbers stay in range at the ends", () => {
    expect(characterLook(-3).grin).toBe(1);
    expect(characterLook(9).goo).toBe(1);
    expect(roomLook(4).sun).toBe(0);
  });
});
