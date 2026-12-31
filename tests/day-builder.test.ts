import { describe, expect, it } from "vitest";
import {
  buildDay,
  checkBuiltRows,
  droppedKeys,
  goalHours,
  goalMinutesFor,
  missedKeys,
  usualStartMinute,
  weekdayPattern,
  type BuilderGoal,
  type BuilderItem,
  type BuilderTask,
  type BuildInput,
} from "@/lib/day-builder";
import { durationKey, type DurationStat } from "@/lib/learned-durations";
import type { TemplateSample } from "@/lib/day-template";

// Mon Jan 11 2027 is the day planned; the week before is the pattern.
const at = (date: string, time: string) => new Date(`${date}T${time}:00`);
const sample = (date: string, from: string, to: string, title: string): TemplateSample => ({
  key: durationKey(title),
  title,
  startsAt: at(date, from),
  endsAt: at(date, to),
});
const item = (date: string, from: string, to: string, title: string, mirrored = false): BuilderItem => ({
  title,
  startsAt: at(date, from),
  endsAt: at(date, to),
  mirrored,
});
const weekday = (date: string): TemplateSample[] => [
  sample(date, "04:30", "05:15", "Workout"),
  sample(date, "05:50", "07:10", "Dash"),
  sample(date, "08:30", "17:30", "Work"),
  sample(date, "18:00", "18:45", "Dinner with Ana"),
  sample(date, "19:45", "20:30", "Wind down"),
];
const goalOf = (title: string) =>
  /dash|troy/i.test(title) ? "dash" : /workout|hike|walk/i.test(title) ? "shape" : /money/i.test(title) ? "money" : null;
const goal = (id: string, leftMinutes: number, extra: Partial<BuilderGoal> = {}): BuilderGoal => ({
  id,
  name: id,
  title: id,
  leftMinutes,
  share: 0,
  usualStart: null,
  ...extra,
});
const task = (id: string, extra: Partial<BuilderTask> = {}): BuilderTask => ({
  id,
  title: id,
  estimatedMinutes: 30,
  minutes: 30,
  source: "estimate",
  due: false,
  ...extra,
});
const build = (extra: Partial<BuildInput> = {}) =>
  buildDay({
    day: at("2027-01-11", "12:00"),
    now: at("2027-01-10", "19:00"),
    samples: ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"].flatMap(weekday),
    items: [],
    stats: [],
    goals: [],
    goalOf,
    tasks: [],
    restDays: new Set(),
    ...extra,
  });
const titles = (rows: Array<{ title: string; picked: boolean }>) => rows.filter((row) => row.picked).map((row) => row.title);
const hhmm = (date: Date) => date.toTimeString().slice(0, 5);

describe("the week's pattern", () => {
  it("repeats the last same weekday at its times", () => {
    const day = build();
    expect(day.rows.map((row) => `${hhmm(row.startsAt)} ${row.title}`)).toEqual([
      "04:30 Workout",
      "05:50 Dash",
      "08:30 Work",
      "18:00 Dinner with Ana",
      "19:45 Wind down",
    ]);
    expect(day.rows.every((row) => row.picked)).toBe(true);
    expect(day.rows[0]!.why).toBe("Planned last Monday");
  });

  it("lets the newest week win: a dropped block stays dropped, a moved one moves", () => {
    const pattern = weekdayPattern(
      [
        ...weekday("2027-01-04"),
        sample("2027-01-11", "06:00", "06:45", "Workout"),
        sample("2027-01-11", "08:30", "17:30", "Work"),
        sample("2027-01-11", "19:45", "20:30", "Wind down"),
      ],
      at("2027-01-18", "12:00"),
    );
    expect(pattern.map((block) => block.title)).toEqual(["Workout", "Work", "Wind down"]);
    expect(pattern[0]).toMatchObject({ startMinute: 360, why: "Planned on your last 2 Mondays" });
  });

  it("offers a one-off without ticking it", () => {
    const day = build({ samples: [...weekday("2027-01-04"), ...weekday("2027-01-05"), sample("2027-01-04", "17:30", "18:00", "Pick up parcel")] });
    const row = day.rows.find((candidate) => candidate.title === "Pick up parcel")!;
    expect(row.picked).toBe(false);
    expect(row.why).toBe("Only last Monday so far");
  });

  it("falls back to the usual workday when the weekday was never planned", () => {
    const day = build({ samples: ["2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"].flatMap(weekday) });
    expect(day.rows).toHaveLength(5);
    expect(day.rows[0]!.why).toBe("Planned on 4 of your last 4 workdays");
  });

  it("plans nothing from too little history", () => {
    expect(build({ samples: weekday("2027-01-05") }).rows).toEqual([]);
  });

  it("grows a block to its real length but never into the next one", () => {
    const stat = (title: string, minutes: number) =>
      ({ key: durationKey(title), aliases: [], usualMinutes: minutes, safeMinutes: minutes }) as unknown as DurationStat;
    const day = build({ stats: [stat("Workout", 60), stat("Dash", 240)] });
    expect(day.rows.map((row) => row.minutes).slice(0, 2)).toEqual([60, 160]);
    expect(hhmm(day.rows[2]!.startsAt)).toBe("08:30");
  });

  it("stays out of a day that already has a plan", () => {
    const own = [
      item("2027-01-11", "09:00", "10:00", "Dentist"),
      item("2027-01-11", "11:00", "12:00", "Errands"),
      item("2027-01-11", "14:00", "15:00", "Read"),
    ];
    expect(build({ items: own })).toMatchObject({ planned: true, rows: [] });
  });

  it("never lands on a meeting from a linked calendar", () => {
    const day = build({ items: [item("2027-01-11", "18:00", "20:30", "Parent evening", true)] });
    expect(titles(day.rows)).not.toContain("Dinner with Ana");
    expect(day.leftOut.join()).toContain("Dinner with Ana");
  });
});

describe("goals", () => {
  it("shares what is still short over the days left", () => {
    const base = { goal: goal("dash", 720), aheadMinutes: 320, onDayMinutes: 80, daysLeft: 7 };
    expect(goalMinutesFor(base)).toBe(50);
    expect(goalMinutesFor({ ...base, daysLeft: 1 })).toBe(90);
    expect(goalMinutesFor({ ...base, aheadMinutes: 640 })).toBe(0);
  });

  it("keeps a goal to the hours it has had, not 7 in the morning", () => {
    const hours = goalHours([at("2027-01-07", "18:50")])!;
    expect(hours).toEqual({ from: 16 * 60 + 50, to: 20 * 60 + 50 });
    expect(goalHours([])).toBeNull();
    const evening = build({ samples: [], goals: [goal("family", 90, { hours })] }).rows[0]!;
    expect(evening.startsAt >= at("2027-01-11", "18:30")).toBe(true);
    const saturday = build({ day: at("2027-01-16", "12:00"), samples: [], goals: [goal("family", 90, { hours })] }).rows[0]!;
    expect(hhmm(saturday.startsAt)).toBe("16:50");
    expect(goalMinutesFor({ goal: goal("family", 15), aheadMinutes: 0, onDayMinutes: 0, daysLeft: 1 })).toBe(0);
  });

  it("counts the rest of the week's pattern before asking for more", () => {
    // Dash is on all five workdays at 80 minutes: 400 covers a 400-minute goal.
    expect(build({ goals: [goal("dash", 400)] }).rows.some((row) => row.kind === "goal")).toBe(false);
    const more = build({ goals: [goal("dash", 720, { hours: { from: 0, to: 24 * 60 } })] }).rows.find((row) => row.kind === "goal")!;
    expect(more.why).toBe("dash is 5h 20m short this week");
    expect(more.minutes).toBe(30); // 50 has no gap once 15 minutes follow Dash
  });

  it("uses the usual hour when it's free, else any open time outside the job", () => {
    const saturday = { day: at("2027-01-16", "12:00"), goals: [goal("money", 60, { usualStart: 16 * 60 })] };
    const free = build(saturday).rows.find((row) => row.kind === "goal")!;
    expect(hhmm(free.startsAt)).toBe("16:00");
    const taken = build({ ...saturday, items: [item("2027-01-16", "15:30", "20:30", "Party", true)] }).rows[0]!;
    expect(taken.startsAt < at("2027-01-16", "15:30")).toBe(true);
    const monday = build({ samples: [], goals: [goal("money", 60)] }).rows[0]!;
    expect(monday.startsAt >= at("2027-01-11", "18:30")).toBe(true);
  });

  it("tops up at most two goals and keeps the day to eight blocks", () => {
    const goals = ["a", "b", "c"].map((id) => goal(id, 600));
    expect(build({ day: at("2027-01-16", "12:00"), goals }).rows.filter((row) => row.kind === "goal")).toHaveLength(2);
    const full = weekday("2027-01-04").concat(
      ["09", "10", "11"].map((hour) => sample("2027-01-04", `${hour}:00`, `${hour}:30`, `Dash ${hour}`)),
    );
    const day = build({ samples: [...weekday("2027-01-05"), ...full.filter((s) => s.title !== "Work"), sample("2027-01-04", "13:00", "14:00", "Dash more")], goals });
    expect(titles(day.rows).length).toBeLessThanOrEqual(8);
    expect(day.leftOut.join()).toContain("your cap");
  });
});

describe("tasks", () => {
  it("puts what's due first and at most two others", () => {
    const day = build({
      day: at("2027-01-16", "12:00"),
      tasks: [task("one"), task("two"), task("three"), task("rent", { due: true, dueOn: "2027-01-16" })],
    });
    expect(day.rows.map((row) => row.title)).toEqual(["rent", "one", "two"]);
    expect(day.rows[0]).toMatchObject({ kind: "due", why: "Due that day", taskId: "rent" });
  });

  it("leaves work tasks to the work block", () => {
    const day = build({ tasks: [task("Fix the spec", { work: true, workHoursOnly: true })] });
    expect(day.rows.some((row) => row.taskId)).toBe(false);
    expect(day.notes).toContain("Inside Work: Fix the spec.");
  });

  it("puts nothing after winding down", () => {
    const day = build({ tasks: [task("long", { minutes: 90 })] });
    for (const row of day.rows.filter((r) => r.kind === "task")) expect(row.endsAt <= at("2027-01-11", "19:45")).toBe(true);
  });
});

describe("days that ask for less", () => {
  it("stays empty on a trip, a day off and a low day", () => {
    const off = new Set(["2027-01-11"]);
    expect(build({ tripDays: off, restDays: off })).toMatchObject({ quiet: "trip", rows: [] });
    expect(build({ restDays: off })).toMatchObject({ quiet: "rest", rows: [] });
    expect(build({ lowDay: true })).toMatchObject({ quiet: "low", rows: [] });
  });

  it("adds only the pattern and what's due after a short night", () => {
    const day = build({ shortNight: true, goals: [goal("dash", 2000)], tasks: [task("later"), task("rent", { due: true, dueOn: "2027-01-11" })] });
    expect(new Set(day.rows.map((row) => row.kind))).toEqual(new Set(["pattern", "due"]));
  });

  it("only plans what's left of today", () => {
    const day = build({ now: at("2027-01-11", "12:00"), goals: [goal("dash", 2000)] });
    expect(day.rows.every((row) => row.startsAt >= at("2027-01-11", "12:00"))).toBe(true);
  });

  it("works tonight's bedtime back from the first block", () => {
    expect(build().notes.join()).toMatch(/Workout at 4:30 AM: in bed by 8:45 PM/);
  });
});

describe("learning from what you leave out", () => {
  const draft = (day: string, skipped: string[]) => ({ at: at(day, "19:00"), offered: ["read", "dash"], skipped });

  it("stops offering a block left out twice in a row, until it's planned again", () => {
    const drafts = [draft("2027-01-04", ["read"]), draft("2027-01-05", ["read"])];
    expect(droppedKeys(drafts, [])).toEqual(new Set(["read"]));
    expect(droppedKeys(drafts.slice(1), [])).toEqual(new Set());
    expect(droppedKeys([...drafts, draft("2027-01-06", [])], [])).toEqual(new Set());
    expect(droppedKeys(drafts, [sample("2027-01-08", "20:00", "20:30", "Read")])).toEqual(new Set());
  });

  it("questions a block planned three times that never happened, on tracked days only", () => {
    const days = ["2027-01-04", "2027-01-05", "2027-01-06"];
    const samples = days.map((day) => sample(day, "06:00", "06:30", "Read"));
    const entries = days.flatMap((day) => ["Dash", "Work", "Dinner"].map((label) => ({ label, startedAt: at(day, "09:00") })));
    const now = at("2027-01-07", "12:00");
    expect(missedKeys(samples, entries, now)).toEqual(new Set(["read"]));
    expect(missedKeys(samples, entries.slice(0, 4), now)).toEqual(new Set());
    expect(missedKeys(samples, [...entries, { label: "Read (est.)", startedAt: at(days[1]!, "20:00") }], now)).toEqual(new Set());
    const row = build({ missed: new Set(["workout"]) }).rows[0]!;
    expect(row).toMatchObject({ title: "Workout", picked: false });
  });
});

describe("before writing", () => {
  it("refuses an empty pick, an overlap and another day", () => {
    const row = (from: string, to: string, date = "2027-01-11") => ({ startsAt: at(date, from), endsAt: at(date, to) });
    const day = at("2027-01-11", "00:00");
    expect(checkBuiltRows([], [], day)).toMatch(/Tick/);
    expect(checkBuiltRows([row("09:00", "10:00")], [row("09:30", "11:00")], day)).toMatch(/changed/);
    expect(checkBuiltRows([row("09:00", "10:00", "2027-01-12")], [], day)).toMatch(/right/);
    expect(checkBuiltRows([row("09:00", "10:00"), row("10:00", "11:00")], [], day)).toBeNull();
  });

  it("needs five sessions before a goal has a usual hour", () => {
    const starts = ["04", "05", "06", "07", "20"].map((hour) => at("2027-01-05", `${hour}:10`));
    expect(usualStartMinute(starts.slice(1))).toBeNull();
    expect(usualStartMinute(starts)).toBe(6 * 60 + 15);
  });
});
