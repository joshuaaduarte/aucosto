import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildPeopleReminders,
  cadencesFromEvents,
  daysUntilBirthday,
  dueDay,
  dueToKeepInTouch,
  formatBirthday,
  keepInTouchStatuses,
  lastContactLabel,
  learnedKeepInTouchStatuses,
  learnedNudgeText,
  learnedRhythm,
  peopleNudgeLine,
  rhythmLabel,
  snoozedPeople,
} from "@/lib/rolodex-reminders";

// The server runs pinned to LA (instrumentation.ts); run these the same way,
// since that's where the "birthday a day early" bug lived.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  process.env.TZ = originalTz;
});

// Tuesday 8 Dec 2026, 6:05 am local.
const now = () => new Date(2026, 11, 8, 6, 5);

describe("daysUntilBirthday", () => {
  it("reads a midnight-UTC birthday by its UTC day (Dec 15 is 7 days away, not 6)", () => {
    expect(daysUntilBirthday("1997-12-15T00:00:00.000Z", now())).toBe(7);
  });

  it("reads a noon-UTC iPhone birthday the same way", () => {
    expect(daysUntilBirthday("1604-12-15T12:00:00.000Z", now())).toBe(7);
  });

  it("is 0 on the day, all day", () => {
    expect(daysUntilBirthday("1990-12-08T00:00:00.000Z", new Date(2026, 11, 8, 23, 59))).toBe(0);
  });

  it("rolls past birthdays to next year", () => {
    expect(daysUntilBirthday("1990-12-07T00:00:00.000Z", now())).toBe(364);
  });

  it("puts Feb 29 on Feb 28 in other years", () => {
    expect(daysUntilBirthday("2000-02-29T00:00:00.000Z", new Date(2027, 1, 27, 9))).toBe(1);
  });

  it("is null without a birthday", () => {
    expect(daysUntilBirthday(null, now())).toBeNull();
    expect(daysUntilBirthday("not a date", now())).toBeNull();
  });
});

describe("formatBirthday", () => {
  it("shows the UTC day", () => {
    expect(formatBirthday("1997-12-15T00:00:00.000Z")).toBe("Dec 15");
  });
});

describe("dueDay", () => {
  it("reads a date picked in a form (midnight UTC) as that calendar day", () => {
    expect(dueDay("2026-12-08T00:00:00.000Z")).toBe(new Date(2026, 11, 8).getTime());
  });
  it("reads any other time locally", () => {
    expect(dueDay("2026-12-08T20:00:00.000Z")).toBe(new Date(2026, 11, 8).getTime());
  });
});

describe("cadencesFromEvents", () => {
  it("keeps the newest setting per person, in any order, and drops turned-off ones", () => {
    const map = cadencesFromEvents([
      { refId: "troy", meta: { days: 14 }, at: new Date(2026, 11, 2) },
      { refId: "troy", meta: { days: 30 }, at: new Date(2026, 11, 1) },
      { refId: "mom", meta: { days: 7 }, at: new Date(2026, 11, 1) },
      { refId: "jack", meta: { days: 7 }, at: new Date(2026, 11, 1) },
      { refId: "jack", meta: { days: null }, at: new Date(2026, 11, 3) },
      { refId: null, meta: { days: 7 }, at: new Date(2026, 11, 3) },
    ]);
    expect([...map.entries()].sort()).toEqual([
      ["mom", 7],
      ["troy", 14],
    ]);
  });
});

describe("keepInTouchStatuses", () => {
  const people = [
    { id: "troy", name: "Troy" },
    { id: "mom", name: "Mom" },
    { id: "new", name: "New" },
    { id: "nocadence", name: "Nobody" },
  ];
  const cadences = new Map([
    ["troy", 14],
    ["mom", 7],
    ["new", 7],
  ]);
  const statuses = keepInTouchStatuses({
    people,
    cadences,
    lastContacts: new Map([
      ["troy", new Date(2026, 10, 20, 18).toISOString()],
      ["mom", new Date(2026, 11, 5, 9).toISOString()],
    ]),
    cadenceSetAt: new Map([["new", new Date(2026, 11, 6)]]),
    now: now(),
  });

  it("measures days since the last contact against the cadence, most overdue first", () => {
    expect(statuses.map((s) => [s.personId, s.daysSince, s.overdueBy])).toEqual([
      ["troy", 18, 4],
      ["mom", 3, -4],
      ["new", null, -5],
    ]);
  });

  it("counts someone never contacted from when the cadence was set", () => {
    expect(dueToKeepInTouch(statuses).map((s) => s.personId)).toEqual(["troy"]);
  });
});

describe("buildPeopleReminders", () => {
  const reminders = buildPeopleReminders({
    birthdays: [
      { personId: "g", name: "Garduno", birthday: "1997-12-15T00:00:00.000Z" },
      { personId: "a", name: "Ana", birthday: "1995-12-09T00:00:00.000Z" },
      { personId: "far", name: "Far", birthday: "1995-12-20T00:00:00.000Z" },
    ],
    followUps: [
      { personId: "troy", name: "Troy", title: "Ask about Austin", followUpDate: "2026-12-08T00:00:00.000Z" },
      { personId: "troy", name: "Troy", title: "Second one", followUpDate: null },
      { personId: "len", name: "Len", title: "Intro to Sam", followUpDate: "2026-12-05T00:00:00.000Z" },
    ],
    keepInTouch: [
      { personId: "troy", name: "Troy", cadenceDays: 14, lastContactAt: null, daysSince: 20, overdueBy: 6 },
      { personId: "jeevan", name: "Jeevan", cadenceDays: 14, lastContactAt: null, daysSince: 15, overdueBy: 1 },
      { personId: "mom", name: "Mom", cadenceDays: 7, lastContactAt: null, daysSince: 2, overdueBy: -5 },
    ],
    giftCounts: new Map([["a", 2]]),
    now: now(),
  });

  it("orders birthdays this week, then follow-ups, then keep-in-touch without repeating a person", () => {
    expect(reminders.map((r) => `${r.kind}:${r.personId}`)).toEqual([
      "birthday:a",
      "birthday:g",
      "follow-up:troy",
      "follow-up:len",
      "keep-in-touch:jeevan",
    ]);
  });

  it("carries gift counts and lateness", () => {
    expect(reminders[0]).toMatchObject({ daysUntil: 1, giftCount: 2 });
    expect(reminders[2]).toMatchObject({ overdueDays: 0 });
    expect(reminders[3]).toMatchObject({ overdueDays: 3 });
  });

  it("puts birthdays tomorrow and a week out plus follow-ups due today in the push", () => {
    expect(peopleNudgeLine(reminders)).toBe(
      "🎂 Ana's birthday is tomorrow. 🎂 Garduno's birthday is in a week. Follow up with Troy.",
    );
  });

  it("sends nothing when there's nothing for today", () => {
    expect(peopleNudgeLine([])).toBeNull();
  });
});

describe("lastContactLabel", () => {
  it("says it plainly", () => {
    expect(lastContactLabel(null)).toBe("no contact logged yet");
    expect(lastContactLabel(0)).toBe("talked today");
    expect(lastContactLabel(1)).toBe("last talked yesterday");
    expect(lastContactLabel(18)).toBe("last talked 3 weeks ago");
    expect(lastContactLabel(95)).toBe("last talked 3 months ago");
  });
});

describe("learned rhythm", () => {
  // now() = Tue 8 Dec 2026.
  const key = (daysAgo: number) => {
    const d = new Date(2026, 11, 8 - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  it("needs three contact days in the last year", () => {
    expect(learnedRhythm([key(30), key(40)], now())).toBeNull();
    expect(learnedRhythm([key(30), key(40), key(400)], now())).toBeNull();
  });

  it("uses the median gap and nudges after twice it", () => {
    const r = learnedRhythm([key(30), key(40), key(50), key(61), key(70)], now())!;
    expect(r.usualGapDays).toBe(10);
    expect(r.thresholdDays).toBe(20);
    expect(r.daysSince).toBe(30);
    expect(r.due).toBe(true);
    expect(learnedRhythm([key(15), key(25), key(35)], now())!.due).toBe(false);
  });

  it("never nudges before 14 days", () => {
    const r = learnedRhythm([key(10), key(15), key(20), key(25)], now())!;
    expect(r.usualGapDays).toBe(5);
    expect(r.thresholdDays).toBe(14);
    expect(r.due).toBe(false);
  });

  it("treats near-daily people (a spouse) as due only after 14 days", () => {
    const daily = Array.from({ length: 20 }, (_, i) => key(i + 1));
    expect(learnedRhythm(daily, now())).toMatchObject({ usualGapDays: 1, thresholdDays: 14, due: false });
    const away = Array.from({ length: 20 }, (_, i) => key(i + 14));
    expect(learnedRhythm(away, now())!.due).toBe(true);
  });

  it("dedupes days", () => {
    expect(learnedRhythm([key(5), key(5), key(10), key(15)], now())!.contactDays).toBe(3);
  });

  it("lets a set cadence (on or off) and a snooze win", () => {
    const contactDays = new Map([
      ["d", [key(30), key(40), key(50)]],
      ["m", [key(30), key(40), key(50)]],
      ["s", [key(30), key(40), key(50)]],
    ]);
    const statuses = learnedKeepInTouchStatuses({
      people: [
        { id: "d", name: "Dustin" },
        { id: "m", name: "Manual" },
        { id: "s", name: "Snoozed" },
      ],
      contactDays,
      manual: new Set(["m"]),
      snoozed: new Set(["s"]),
      now: now(),
    });
    expect(statuses.map((s) => s.personId)).toEqual(["d"]);
    expect(statuses[0]).toMatchObject({ learned: true, cadenceDays: 10, daysSince: 30, overdueBy: 10 });
  });

  it("snoozes for 30 days", () => {
    const snoozed = snoozedPeople(
      [
        { refId: "a", at: new Date(2026, 10, 20) },
        { refId: "b", at: new Date(2026, 9, 1) },
      ],
      now(),
    );
    expect([...snoozed]).toEqual(["a"]);
  });

  it("says it plainly", () => {
    expect(rhythmLabel(10)).toBe("every 10 days");
    expect(rhythmLabel(14)).toBe("every 2 weeks");
    expect(rhythmLabel(30)).toBe("every 4 weeks");
    expect(rhythmLabel(90)).toBe("every 3 months");
    expect(learnedNudgeText("Dustin", 10, 30)).toBe("You usually talk to Dustin every 10 days. It has been 30 days.");
    expect(learnedNudgeText("Dustin", 14, 35)).toBe("You usually talk to Dustin every 2 weeks. It has been 5 weeks.");
  });

  it("puts set cadences first and shows at most two learned nudges", () => {
    const status = (id: string, learned: boolean) => ({
      personId: id,
      name: id,
      cadenceDays: 7,
      lastContactAt: null,
      daysSince: 20,
      overdueBy: 5,
      ...(learned ? { learned: true } : {}),
    });
    const reminders = buildPeopleReminders({
      birthdays: [],
      followUps: [],
      keepInTouch: [status("l1", true), status("l2", true), status("l3", true), status("m1", false)],
      now: now(),
    });
    expect(reminders.map((r) => r.personId)).toEqual(["m1", "l1", "l2"]);
    expect(peopleNudgeLine(reminders)).toBe("It has been a while since you talked to l1.");
  });
});
