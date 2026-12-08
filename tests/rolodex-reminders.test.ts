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
  peopleNudgeLine,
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
