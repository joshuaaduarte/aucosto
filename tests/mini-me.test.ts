import { describe, expect, it } from "vitest";
import {
  deriveMiniMe,
  fmtMinutes,
  partnerPhoneLine,
  expectedSteps,
  isTeethHabitTitle,
  levelFor,
  missedTwiceInARow,
  nextPhoneMood,
  pointsFromRows,
  rotScore,
  stageFromScore,
  type MiniMeInput,
} from "@/lib/mini-me";
import { moodKey, moodPicture, roomLight, roomPieces } from "@/lib/mini-me-look";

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
  it("a good day has nothing slipping and he stays Bright", () => {
    const view = deriveMiniMe(input());
    expect(view.slipping).toBe(0);
    expect(view.stageName).toBe("Bright");
    expect(view.mood).toBe("bright");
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

});

describe("look", () => {
  const unlocks = { lamp: false, arlo: true, bed: true, shoes: false, poster: false, hoodie: false };
  const slips = { tired: 0, teeth: 0, hungry: 0, stiff: 0, money: 0, habitsMissed: 0 };

  it("moods follow the stage, and building a drone wins", () => {
    expect(moodKey(-3)).toBe("bright");
    expect(moodKey(0.8)).toBe("good");
    expect(moodKey(2.1)).toBe("drifting");
    expect(moodKey(3)).toBe("zoned");
    expect(moodKey(9)).toBe("empty");
    expect(moodKey(4, true)).toBe("focus");
    expect(moodKey(Number.NaN)).toBe("bright");
  });

  it("pictures carry the outfits he owns", () => {
    expect(moodPicture("good")).toBe("/mini-me/josh-good.webp");
    expect(moodPicture("zoned", ["headphones", "beanie"])).toBe("/mini-me/josh-zoned-beanie-phones.webp");
    expect(moodPicture("focus", ["telescope", "headphones"])).toBe("/mini-me/josh-focus-phones.webp");
  });

  it("the room shows each slip, unlock and purchase, and nothing gross", () => {
    const calm = roomPieces({ stage: 0, slips, unlocks, building: false, owned: [] });
    expect(calm).toEqual(expect.arrayContaining(["unlock_bed", "unlock_arlo_happy", "poster_chart", "plant_ok_1", "plant_ok_2", "hair"]));
    expect(calm).not.toContain("mess_1");
    const rough = roomPieces({
      stage: 3.4,
      slips: { ...slips, tired: 1, hungry: 1, money: 1, stiff: 1, habitsMissed: 2 },
      unlocks,
      building: true,
      owned: ["beanie", "telescope"],
    });
    expect(rough).toEqual(
      expect.arrayContaining([
        "unlock_arlo_low",
        "plant_wilt_1",
        "plant_wilt_2",
        "slip_tired",
        "slip_hungry",
        "slip_money",
        "shoes_dusty",
        "mess_1",
        "mess_2",
        "focus_drone",
        "shop_telescope",
        "acc_beanie",
      ]),
    );
    expect(rough).not.toContain("hair");
  });

  it("the room dims with the mood and brightens while he builds", () => {
    expect(roomLight(0, 12).night).toBe(false);
    expect(roomLight(0, 21).night).toBe(true);
    expect(roomLight(4, 12).dim).toBe(1);
    // The window light follows the hour.
    expect([5, 7, 12, 16, 19].map((h) => roomLight(0, h).time)).toEqual(["night", "dawn", "day", "golden", "night"]);
    expect(roomLight(4, 12).backdrop).not.toEqual(roomLight(0, 12).backdrop);
    expect(roomLight(4, 12, true).dim).toBe(0);
    expect(roomLight(4, 12, true).phoneGlow).toBe(0);
  });
});

describe("phone mood on the pause page", () => {
  it("says how many phone minutes until the next mood down", () => {
    const view = deriveMiniMe(input());
    expect(view.stageName).toBe("Bright");
    expect(view.phoneMood).toEqual({ minutes: 20, topApp: "Instagram", next: { name: "Good", inMinutes: 3 } });
  });

  it("counts minutes after 9 PM double", () => {
    expect(nextPhoneMood(input({ now: new Date(2026, 11, 19, 21, 30) }), 0)).toEqual({ name: "Good", inMinutes: 2 });
  });

  it("has no next mood at the bottom, and no phone mood without phone data", () => {
    expect(deriveMiniMe(input({ phone: { minutes: 300, lateMinutes: 0, topApp: "Instagram" } })).phoneMood?.next).toBeNull();
    expect(deriveMiniMe(input({ phone: null })).phoneMood).toBeNull();
  });
});

describe("partnerPhoneLine", () => {
  it("says the minutes and the top app, or that none came in", () => {
    expect(partnerPhoneLine("Josh", null)).toBe("No phone time from Josh yet today.");
    expect(partnerPhoneLine("Josh", { minutes: 3, topApp: "Instagram" })).toBe("3m on his phone apps today.");
    expect(partnerPhoneLine("Josh", { minutes: 95, topApp: "Instagram" })).toBe(`${fmtMinutes(95)} on his phone apps today, most on Instagram.`);
  });
});
