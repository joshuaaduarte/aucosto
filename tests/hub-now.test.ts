import { describe, expect, it } from "vitest";
import { buildTodayTimeline, pickNowCards } from "@/app/app/_lib/hub-now";

const base = { sleepState: "none" as const, reflectedToday: false };

describe("pickNowCards", () => {
  it("shows only the sleep card while asleep", () => {
    expect(pickNowCards({ ...base, moment: "day", sleepState: "running" })).toEqual(["sleep"]);
    expect(pickNowCards({ ...base, moment: "morning", sleepState: "running" })).toEqual(["sleep"]);
  });

  it("shows sleep and the morning check-in until the morning is done", () => {
    expect(pickNowCards({ ...base, moment: "morning" })).toEqual(["sleep", "morning"]);
    expect(pickNowCards({ ...base, moment: "day", sleepState: "logged" })).toEqual(["focus"]);
  });

  it("falls back to focus during the day", () => {
    expect(pickNowCards({ ...base, moment: "day" })).toEqual(["focus"]);
  });

  it("asks for the reflection, then bed, in the evening", () => {
    expect(pickNowCards({ ...base, moment: "evening" })).toEqual(["reflect-today", "sleep"]);
    expect(pickNowCards({ ...base, moment: "evening", reflectedToday: true })).toEqual(["sleep"]);
    expect(pickNowCards({ ...base, moment: "evening", reflectedToday: true, sleepState: "logged" })).toEqual(["focus"]);
  });
});

describe("buildTodayTimeline", () => {
  const at = (h: number) => new Date(2026, 10, 3, h);
  it("merges plan blocks and events by time, once each, without all-day events", () => {
    const rows = buildTodayTimeline({
      planBlocks: [{ id: "p1", title: "Deep work", startsAt: at(9), endsAt: at(11) }],
      events: [
        { id: "p1", title: "Deep work", startsAt: at(9), endsAt: at(11) },
        { id: "e1", title: "Dentist", startsAt: at(8), endsAt: at(9) },
        { id: "e2", title: "Holiday", startsAt: at(0), endsAt: at(23), allDay: true },
      ],
      now: at(10),
      formatTime: (d) => `${d.getHours()}h`,
    });
    const plain = { plannedLabel: null, fixed: false, canToggleFixed: false, change: "none", deferred: false, progress: null };
    expect(rows).toEqual([
      { id: "e1", title: "Dentist", timeLabel: "8h", past: true, kind: "event", done: false, inProgress: false, workLabel: null, ...plain },
      { id: "p1", title: "Deep work", timeLabel: "9h", past: false, kind: "plan", done: false, inProgress: false, workLabel: null, ...plain },
    ]);
  });

  it("carries worked and running state from linked time", () => {
    const rows = buildTodayTimeline({
      planBlocks: [
        { id: "p1", title: "Deep work", startsAt: at(9), endsAt: at(11) },
        { id: "p2", title: "Email", startsAt: at(12), endsAt: at(13) },
      ],
      events: [],
      now: at(10),
      formatTime: (d) => `${d.getHours()}h`,
      work: new Map([
        ["p1", { done: true, inProgress: false, label: "42m of 2h" }],
        ["p2", { done: false, inProgress: true, label: "On it now" }],
      ]),
    });
    expect(rows.map((row) => [row.id, row.done, row.inProgress, row.workLabel])).toEqual([
      ["p1", true, false, "42m of 2h"],
      ["p2", false, true, "On it now"],
    ]);
  });

  it("shows the real start for done blocks and the forecast for blocks ahead", () => {
    const min = (h: number, m: number) => new Date(2026, 10, 3, h, m);
    const rows = buildTodayTimeline({
      planBlocks: [
        { id: "p1", title: "Lunch", startsAt: at(12), endsAt: at(13) },
        { id: "p2", title: "Wrap up", startsAt: at(16), endsAt: min(16, 30) },
        { id: "p3", title: "Dinner with Ana", startsAt: min(17, 30), endsAt: min(18, 30) },
      ],
      events: [],
      now: min(16, 40),
      formatTime: (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`,
      work: new Map([["p1", { done: true, inProgress: false, label: "42m of 1h", firstStartedAt: min(13, 16) }]]),
      live: new Map([
        ["p2", { state: "ahead", forecastStart: min(16, 45), forecastEnd: at(17), change: "shorten", fixed: false, canToggleFixed: true }],
        ["p3", { state: "ahead", forecastStart: min(17, 30), forecastEnd: min(18, 30), change: "none", fixed: true, canToggleFixed: true }],
      ]),
    });
    expect(rows.map((row) => [row.timeLabel, row.plannedLabel, row.change, row.fixed, row.past])).toEqual([
      ["13:16", "12:00", "none", false, true],
      ["16:45", "16:00", "shorten", false, false],
      ["17:30", null, "none", true, false],
    ]);
  });
});
