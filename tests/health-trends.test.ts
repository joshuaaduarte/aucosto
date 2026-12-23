import { describe, expect, it } from "vitest";
import {
  foldTotalsDays,
  foldTotalsNights,
  healthTotals,
  readHealthTotalsMeta,
  shouldRecordTotals,
  sleepNights,
  type HealthTotalsDay,
} from "@/lib/health-sync";
import {
  averageClock,
  clockGap,
  dataSources,
  dayKeysEnding,
  formatClock,
  formatDuration,
  kgToLb,
  lbToKg,
  mergeNights,
  mergeSessions,
  parseHealthRange,
  sessionGroup,
  sessionsByWeek,
  summarizeSleep,
  summarizeWeight,
  usualFor,
  versusUsual,
  weekStartKey,
  weightAverages,
  weightReadings,
} from "@/lib/health-trends";

// Local wall-clock times, so these read the same in any test time zone.
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const empty = { sleep: [], workouts: [], mindful: [], steps: [], exerciseMinutes: [] };

describe("sleep stages", () => {
  it("counts deep, REM and light minutes, even under a plain phone span", () => {
    const nights = sleepNights([
      // The phone's plain "asleep" span covers the ring's stages.
      { start: local(2026, 12, 13, 21, 0), end: local(2026, 12, 14, 4, 30) },
      { start: local(2026, 12, 13, 21, 10), end: local(2026, 12, 13, 22, 10), stage: "deep" },
      { start: local(2026, 12, 13, 22, 10), end: local(2026, 12, 14, 2, 10), stage: "core" },
      { start: local(2026, 12, 14, 2, 10), end: local(2026, 12, 14, 3, 40), stage: "rem" },
    ]);
    expect(nights).toHaveLength(1);
    expect(nights[0]?.asleepMinutes).toBe(450);
    expect(nights[0]?.stages).toEqual({ deep: 60, rem: 90, core: 240 });
  });

  it("leaves stages empty when the source doesn't label them", () => {
    const nights = sleepNights([{ start: local(2026, 12, 13, 22), end: local(2026, 12, 14, 5) }]);
    expect(nights[0]?.stages).toBeNull();
  });
});

describe("stored totals with the new measures", () => {
  const sync = {
    ...empty,
    steps: [{ date: "2026-12-13", value: 6936 }],
    activeCalories: [{ date: "2026-12-13", value: 412.6 }],
    restingHeartRate: [
      { date: "2026-12-13", value: 58.44 },
      { date: "2026-12-12", value: 0 },
    ],
    weightKg: [{ date: "2026-12-13", value: 95.2549 }],
  };

  it("keeps each measure per day, dropping zero readings of heart rate", () => {
    const totals = healthTotals(sync);
    expect(totals.days).toEqual([
      { date: "2026-12-13", steps: 6936, exerciseMinutes: null, activeCalories: 413, restingHeartRate: 58.4, weightKg: 95.25 },
    ]);
    expect(readHealthTotalsMeta(totals)).toEqual(totals);
  });

  it("records again when a measure shows up for a day it already sent", () => {
    const before = healthTotals({ ...empty, steps: sync.steps });
    const after = healthTotals(sync);
    const now = local(2026, 12, 13, 18);
    const last = { at: local(2026, 12, 13, 17, 50), meta: before };
    expect(shouldRecordTotals({ last, next: before, now })).toBe(false);
    expect(shouldRecordTotals({ last, next: after, now })).toBe(true);
  });

  it("folds measure by measure, so a later sync without calories keeps them", () => {
    const withCalories = { at: local(2026, 12, 13, 9), meta: healthTotals(sync) };
    const stepsOnly = {
      at: local(2026, 12, 13, 20),
      meta: healthTotals({ ...empty, steps: [{ date: "2026-12-13", value: 9100 }] }),
    };
    const day = foldTotalsDays([withCalories, stepsOnly]).get("2026-12-13");
    expect(day?.steps).toBe(9100);
    expect(day?.activeCalories).toBe(413);
  });

  it("keeps one copy of each night, the newest", () => {
    const night = { start: "2026-12-13T05:00:00.000Z", end: "2026-12-13T12:00:00.000Z", asleepMinutes: 400 };
    const nights = foldTotalsNights([
      { at: local(2026, 12, 13, 8), meta: { days: [], nights: [night] } },
      { at: local(2026, 12, 13, 9), meta: { days: [], nights: [{ ...night, asleepMinutes: 405 }] } },
    ]);
    expect(nights).toEqual([{ ...night, asleepMinutes: 405 }]);
  });
});

describe("nights for the page", () => {
  it("files a night under the morning, prefers Health, and fills gaps with hand logs", () => {
    const nights = mergeNights({
      healthNights: [
        {
          start: local(2026, 12, 12, 21, 15).toISOString(),
          end: local(2026, 12, 13, 4, 40).toISOString(),
          asleepMinutes: 410,
        },
      ],
      sleepSessions: [
        // Saved from Health the same night: skipped.
        { startedAt: local(2026, 12, 12, 21, 15), endedAt: local(2026, 12, 13, 4, 40) },
        // Logged by hand on a morning Health missed.
        { startedAt: local(2026, 12, 13, 22, 0), endedAt: local(2026, 12, 14, 5, 0) },
        // A nap isn't a night.
        { startedAt: local(2026, 12, 14, 13, 0), endedAt: local(2026, 12, 14, 14, 0) },
      ],
    });
    expect(nights.map((night) => [night.date, night.source, night.asleepMinutes, night.inBedMinutes])).toEqual([
      ["2026-12-13", "apple_health", 410, 445],
      ["2026-12-14", "logged", null, 420],
    ]);
  });

  it("averages bedtimes across midnight and counts nights near the targets", () => {
    expect(averageClock([local(2026, 12, 1, 23, 0), local(2026, 12, 2, 1, 0)])).toBe(0);
    expect(formatClock(21 * 60 + 5)).toBe("9:05 PM");
    expect(formatClock(0)).toBe("12:00 AM");
    expect(clockGap(30, 1410)).toBe(60);
    const night = (bedH: number, bedM: number, wakeH: number, wakeM: number, day: number) => ({
      date: `2026-12-${day}`,
      bedAt: local(2026, 12, day - 1, bedH, bedM),
      wakeAt: local(2026, 12, day, wakeH, wakeM),
      inBedMinutes: 0,
      asleepMinutes: 420,
      stages: null,
      source: "apple_health" as const,
    });
    const summary = summarizeSleep([night(20, 55, 4, 35, 10), night(22, 30, 6, 0, 11)], {
      bedtime: 21 * 60,
      wake: 4 * 60 + 30,
    });
    expect(summary.onTimeBed).toBe(1);
    expect(summary.onTimeWake).toBe(1);
    expect(summary.averageMinutes).toBe(420);
    expect(formatDuration(452)).toBe("7h 32m");
    expect(formatDuration(45)).toBe("45m");
  });
});

describe("usual and comparisons", () => {
  const days = new Map<string, HealthTotalsDay>(
    dayKeysEnding("2026-12-14", 10).map((date, index) => [
      date,
      { date, steps: index === 9 ? 1200 : 8000, exerciseMinutes: null },
    ]),
  );

  it("averages the days before today, and needs five of them", () => {
    expect(usualFor(days, "2026-12-14", "steps")).toBe(8000);
    expect(usualFor(days, "2026-12-14", "activeCalories")).toBeNull();
    const few = new Map([...days].slice(-4));
    expect(usualFor(few, "2026-12-14", "steps")).toBeNull();
  });

  it("says how a number sits against the usual in neutral words", () => {
    expect(versusUsual(8300, 8000)).toBe("about your usual");
    expect(versusUsual(10000, 8000)).toBe("25% above your usual");
    expect(versusUsual(6000, 8000)).toBe("25% below your usual");
    expect(versusUsual(6000, null)).toBeNull();
  });

  it("reads the range from the URL, defaulting to 30 days", () => {
    expect(parseHealthRange("7")).toBe(7);
    expect(parseHealthRange("90")).toBe(90);
    expect(parseHealthRange("12")).toBe(30);
    expect(parseHealthRange(undefined)).toBe(30);
  });
});

describe("weight", () => {
  it("keeps one reading a day, a hand log winning, and smooths over 7 days", () => {
    const days = new Map<string, HealthTotalsDay>([
      ["2026-12-01", { date: "2026-12-01", steps: null, exerciseMinutes: null, weightKg: 95 }],
      ["2026-12-03", { date: "2026-12-03", steps: null, exerciseMinutes: null, weightKg: 96 }],
    ]);
    const points = weightReadings({ days, logs: [{ at: local(2026, 12, 3, 7), kg: 94 }, { at: local(2026, 12, 10, 7), kg: 93 }] });
    expect(points).toEqual([
      { date: "2026-12-01", kg: 95 },
      { date: "2026-12-03", kg: 94 },
      { date: "2026-12-10", kg: 93 },
    ]);
    const averaged = weightAverages(points);
    expect(averaged[1]?.averageKg).toBe(94.5);
    // Dec 10's window (Dec 4 to 10) holds only its own reading.
    expect(averaged[2]?.averageKg).toBe(93);
    const summary = summarizeWeight(points, dayKeysEnding("2026-12-10", 10));
    expect(summary?.latestKg).toBe(93);
    expect(summary?.changeKg).toBe(-2);
    expect(kgToLb(lbToKg(210))).toBeCloseTo(210, 6);
  });
});

describe("sessions", () => {
  it("groups labels the way the training plan does", () => {
    expect(sessionGroup("Walk")).toBe("walk");
    expect(sessionGroup("Walk Arlo")).toBe("walk");
    expect(sessionGroup("Strength training")).toBe("strength");
    expect(sessionGroup("Hip mobility")).toBe("mobility");
    expect(sessionGroup("Stretching")).toBe("mobility");
    expect(sessionGroup("Run")).toBe("cardio");
    expect(sessionGroup("Pickleball")).toBe("other");
  });

  it("counts a Health workout and its time entry once, keeping Health's calories", () => {
    const sessions = mergeSessions({
      workouts: [
        {
          id: "health:workout:1",
          label: "Walk",
          startsAt: local(2026, 12, 14, 5, 0),
          endsAt: local(2026, 12, 14, 5, 30),
          minutes: 30,
          energyKcal: 140,
          distanceMeters: 2400,
          logged: true,
        },
        {
          id: "health:workout:2",
          label: "Strength training",
          startsAt: local(2026, 12, 15, 5, 0),
          endsAt: local(2026, 12, 15, 5, 40),
          minutes: 40,
          logged: false,
        },
      ],
      entries: [
        { id: "a", label: "Walk", category: "exercise", startedAt: local(2026, 12, 14, 5, 2), endedAt: local(2026, 12, 14, 5, 31) },
        { id: "b", label: "Hip mobility", category: "self-care", startedAt: local(2026, 12, 16, 4, 40), endedAt: local(2026, 12, 16, 4, 52) },
        { id: "c", label: "Deep work", category: "work", startedAt: local(2026, 12, 16, 6), endedAt: local(2026, 12, 16, 8) },
        { id: "d", label: "Gym", category: "exercise", startedAt: local(2026, 12, 16, 17), endedAt: null },
      ],
    });
    expect(sessions.map((session) => [session.label, session.source, session.group])).toEqual([
      ["Hip mobility", "timed", "mobility"],
      ["Strength training", "apple_health", "strength"],
      ["Walk", "timed", "walk"],
    ]);
    expect(sessions[2]?.energyKcal).toBe(140);
    expect(sessions[2]?.distanceMeters).toBe(2400);

    const weeks = sessionsByWeek(sessions, dayKeysEnding("2026-12-20", 14));
    expect(weeks.map((week) => [week.weekStart, week.total])).toEqual([
      ["2026-12-07", 0],
      ["2026-12-14", 3],
    ]);
    expect(weeks[1]?.groups).toEqual({ walk: 1, strength: 1, mobility: 1, cardio: 0, other: 0 });
    expect(weekStartKey(local(2026, 12, 20, 9))).toBe("2026-12-14");
  });
});

describe("nights nobody reported", () => {
  const estimate = { start: new Date(2026, 11, 20, 23), end: new Date(2026, 11, 21, 5), asleepMinutes: 350 };
  it("fills a morning from the phone going quiet", () => {
    expect(mergeNights({ healthNights: [], sleepSessions: [], estimates: [estimate] })).toMatchObject([
      { date: "2026-12-21", asleepMinutes: 350, source: "estimate" },
    ]);
  });
  it("gives way to a logged night", () => {
    const nights = mergeNights({
      healthNights: [],
      sleepSessions: [{ startedAt: new Date(2026, 11, 20, 22), endedAt: new Date(2026, 11, 21, 5) }],
      estimates: [estimate],
    });
    expect(nights.map((night) => night.source)).toEqual(["logged"]);
  });
});

describe("one workout from two apps", () => {
  const workout = (id: string, startMinute: number, minutes: number, extra = {}) => ({
    id,
    label: "Run",
    startsAt: new Date(2026, 11, 21, 7, startMinute),
    endsAt: new Date(2026, 11, 21, 7, startMinute + minutes),
    minutes,
    logged: false,
    ...extra,
  });
  it("keeps one, with what either app knew", () => {
    const sessions = mergeSessions({
      workouts: [workout("strava", 0, 30, { distanceMeters: 5000 }), workout("oura", 2, 27, { energyKcal: 300 })],
      entries: [],
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: "strava", distanceMeters: 5000, energyKcal: 300 });
  });
  it("keeps back-to-back workouts apart", () => {
    expect(mergeSessions({ workouts: [workout("a", 0, 20), workout("b", 20, 20)], entries: [] })).toHaveLength(2);
  });
});

describe("dataSources", () => {
  it("says when each measure last arrived; an estimate isn't sleep arriving", () => {
    const rows = dataSources({
      days: new Map([["2026-12-21", { date: "2026-12-21", steps: 2929, exerciseMinutes: null }]]),
      nights: mergeNights({
        healthNights: [],
        sleepSessions: [],
        estimates: [{ start: new Date(2026, 11, 20, 23), end: new Date(2026, 11, 21, 5), asleepMinutes: 350 }],
      }),
      workoutDates: ["2026-12-10"],
      weights: [{ date: "2026-12-16", kg: 95 }],
      todayKey: "2026-12-21",
    });
    const by = Object.fromEntries(rows.map((row) => [row.key, [row.lastDate, row.fresh]]));
    expect(by).toEqual({
      steps: ["2026-12-21", true],
      activeCalories: [null, false],
      sleep: [null, false],
      workouts: ["2026-12-10", false],
      weight: ["2026-12-16", true],
      restingHeartRate: [null, false],
    });
  });
});
