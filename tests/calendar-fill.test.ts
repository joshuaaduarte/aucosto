// The Dec 21 fill fixes: drafts never land on what's already on the day,
// Fit them in puts what's due first, leaves room after work, stops at the
// 8-block cap and splits long tasks, and the workload line.
import { describe, expect, it } from "vitest";

// These cases are about which blocks repeat, not how full a day is.
const ANY_DAY = { minBlocksPerDay: 1 };
import {
  learnDayTemplate,
  leftOutLine,
  planDraftFromTemplate,
  type TemplateSample,
} from "@/lib/day-template";
import { dayWorkload, workloadInputs } from "@/lib/plan-load";
import {
  FIT_DAY_END,
  checkFitWindows,
  fitChunks,
  fitTasksIntoDay,
  orderForFit,
  partTitle,
} from "@/lib/task-fit";

const at = (hhmm: string, day = "2026-12-09") => new Date(`${day}T${hhmm}:00`);
const time = (date: Date) => date.toTimeString().slice(0, 5);

describe("usual-day draft never overlaps the day", () => {
  // Thursday 2026-12-03; five earlier workdays with Dash 6:30–7:30 and a 9:00 review.
  const target = new Date(2026, 11, 3, 12, 0);
  const days = [[11, 2], [11, 1], [10, 27], [10, 26], [10, 25]] as const;
  const samples: TemplateSample[] = days.flatMap(([month, date]) => [
    { key: "dash", title: "Dash", startsAt: new Date(2026, month, date, 6, 30), endsAt: new Date(2026, month, date, 7, 30) },
    { key: "review", title: "Review", startsAt: new Date(2026, month, date, 9, 0), endsAt: new Date(2026, month, date, 9, 30) },
  ]);
  const template = learnDayTemplate(samples, target, ANY_DAY);
  const on = (h: number, m: number) => new Date(2026, 11, 3, h, m);

  it("slides a usual block past a meeting into the next gap", () => {
    const plan = planDraftFromTemplate({
      template,
      target,
      existing: [],
      stats: [],
      busy: [{ startsAt: on(6, 0), endsAt: on(7, 0) }],
    });
    expect(plan.blocks.map((b) => [b.title, time(b.startsAt), time(b.endsAt), b.shifted])).toEqual([
      ["Dash", "07:00", "08:00", true],
      ["Review", "09:00", "09:30", false],
    ]);
    expect(plan.leftOut).toEqual([]);
  });

  it("leaves a block out (and names it) when the gap is over 90 minutes away", () => {
    const plan = planDraftFromTemplate({
      template,
      target,
      existing: [],
      stats: [],
      busy: [{ startsAt: on(6, 0), endsAt: on(9, 45) }],
    });
    expect(plan.blocks.map((b) => [b.title, time(b.startsAt)])).toEqual([["Review", "09:45"]]);
    expect(plan.leftOut.map((b) => b.title)).toEqual(["Dash"]);
    expect(leftOutLine(plan.leftOut)).toBe(
      "Left out Dash: something's already on the calendar at that time.",
    );
  });

  it("never returns blocks that overlap anything busy", () => {
    const busy = [
      { startsAt: on(6, 45), endsAt: on(7, 15) },
      { startsAt: on(8, 50), endsAt: on(9, 10) },
    ];
    const plan = planDraftFromTemplate({ template, target, existing: [], stats: [], busy });
    for (const block of plan.blocks) {
      for (const span of busy) {
        expect(block.startsAt < span.endsAt && block.endsAt > span.startsAt).toBe(false);
      }
    }
  });

  it("drafts exactly as before when the day is empty", () => {
    const plan = planDraftFromTemplate({ template, target, existing: [], stats: [] });
    expect(plan.blocks.map((b) => [b.title, time(b.startsAt), b.shifted])).toEqual([
      ["Dash", "06:30", false],
      ["Review", "09:00", false],
    ]);
  });
});

describe("Fit them in", () => {
  const day = at("00:00");
  const task = (id: string, minutes = 30, extra: Record<string, unknown> = {}) => ({
    id,
    title: id,
    estimatedMinutes: null,
    minutes,
    source: "default" as const,
    ...extra,
  });

  it("puts overdue and due tasks first, keeping list order otherwise", () => {
    const ordered = orderForFit([
      { id: "a", dueOn: null },
      { id: "b", dueOn: "2026-12-12" },
      { id: "c", dueOn: null },
      { id: "d", dueOn: "2026-12-08" },
    ]);
    expect(ordered.map((t) => t.id)).toEqual(["d", "b", "a", "c"]);
  });

  it("leaves 15 minutes after a work block and after a placed work task", () => {
    const result = fitTasksIntoDay({
      tasks: [task("w", 30, { work: true }), task("x", 30)],
      busy: [{ startsAt: at("09:00"), endsAt: at("10:00"), bufferAfterMinutes: 15 }],
      day,
      now: at("09:55"),
    });
    expect(result.placed.map((p) => [p.taskId, time(p.startsAt)])).toEqual([
      ["w", "10:15"],
      ["x", "11:00"],
    ]);
  });

  it("stops at the 8-block cap, counting what's already planned", () => {
    const result = fitTasksIntoDay({
      tasks: [task("a"), task("b"), task("c")],
      busy: [],
      day,
      now: at("08:00"),
      blocksOnDay: 6,
    });
    expect(result.placed.map((p) => p.taskId)).toEqual(["a", "b"]);
    expect(result.unplaced.map((u) => [u.taskId, u.reason])).toEqual([["c", "cap"]]);
  });

  it("splits a long task into chunks of at most 90 minutes, all or none", () => {
    expect(fitChunks(60)).toEqual([60]);
    expect(fitChunks(150)).toEqual([75, 75]);
    expect(fitChunks(200)).toEqual([70, 65, 65]);
    expect(fitChunks(240).reduce((a, b) => a + b, 0)).toBe(240);
    const result = fitTasksIntoDay({
      tasks: [task("spec", 150)],
      busy: [{ startsAt: at("10:00"), endsAt: at("11:00") }],
      day,
      now: at("08:00"),
    });
    expect(
      result.placed.map((p) => [partTitle(p.title, p.part), time(p.startsAt), time(p.endsAt)]),
    ).toEqual([
      ["spec (1 of 2)", "08:00", "09:15"],
      ["spec (2 of 2)", "11:05", "12:20"],
    ]);
    const tooLate = fitTasksIntoDay({ tasks: [task("spec", 150)], busy: [], day, now: at("19:00") });
    expect(tooLate.placed).toEqual([]);
    expect(tooLate.unplaced[0]!.reason).toBe("no_room");
  });

  it("chunks pass the write-time check", () => {
    const result = fitTasksIntoDay({ tasks: [task("spec", 200)], busy: [], day, now: at("08:00") });
    expect(result.placed).toHaveLength(3);
    expect(checkFitWindows(result.placed, [], day)).toBeNull();
  });

  it("ends the fill half an hour before the live day ends (bed by 9)", () => {
    expect(FIT_DAY_END).toEqual({ hour: 20, minute: 30 });
  });
});

describe("workload line", () => {
  const day = at("00:00", "2026-12-10");
  const block = (title: string, from: string, to: string, sourceTool: string | null = null) => ({
    title,
    startsAt: at(from, "2026-12-10"),
    endsAt: at(to, "2026-12-10"),
    allDay: false,
    status: "confirmed",
    sourceTool,
  });

  it("counts hours planned and open across the waking day, meetings included", () => {
    const items = [
      block("Dash", "06:00", "08:00"),
      block("Standup", "09:00", "09:30", "feed"),
      block("Lucid focus", "09:00", "12:00"),
      block("Sleep", "21:00", "23:00", "rhythm"),
    ];
    const load = dayWorkload({ ...workloadInputs(items, day), day, now: at("20:00", "2026-12-09") });
    expect(load).toMatchObject({ plannedMinutes: 300, openMinutes: 660, blockCount: 2, overCap: false });
    expect(load!.line).toBe("5h planned · 11h open");
  });

  it("flags a day over the 8-block cap and counts today from now", () => {
    const items = Array.from({ length: 9 }, (_, i) =>
      block(`b${i}`, `${String(8 + i).padStart(2, "0")}:00`, `${String(8 + i).padStart(2, "0")}:30`),
    );
    const load = dayWorkload({ ...workloadInputs(items, day), day, now: at("12:00", "2026-12-10") });
    expect(load!.overCap).toBe(true);
    expect(load!.fromNow).toBe(true);
    // 12:00–21:00 = 9h window; 12:00–12:30 … 16:00–16:30 = 5 half hours.
    expect(load!.line).toBe("Rest of today: 2h 30m planned · 6h 30m open · 9 blocks (cap 8)");
  });

  it("says nothing for an empty or past day", () => {
    expect(dayWorkload({ own: [], fixed: [], day, now: at("08:00", "2026-12-10") })).toBeNull();
    expect(
      dayWorkload({ ...workloadInputs([block("a", "08:00", "09:00")], day), day, now: at("08:00", "2026-12-12") }),
    ).toBeNull();
  });
});

describe("usual day learns from real plans only", () => {
  it("skips days with fewer than 3 blocks, so one-block days don't crowd out real plans", () => {
    const target = new Date(2026, 11, 21, 12, 0); // Monday
    // Dec 8–11: full plans. Dec 15–18 (newer): one block each.
    const full = [[11, 8], [11, 9], [11, 10], [11, 11]] as const;
    const thin = [[11, 15], [11, 16], [11, 17], [11, 18]] as const;
    const samples: TemplateSample[] = [
      ...full.flatMap(([m, d]) => [
        { key: "dash", title: "Dash", startsAt: new Date(2026, m, d, 6, 30), endsAt: new Date(2026, m, d, 7, 30) },
        { key: "lucid", title: "Lucid", startsAt: new Date(2026, m, d, 9, 0), endsAt: new Date(2026, m, d, 12, 0) },
        { key: "walk", title: "Walk Arlo", startsAt: new Date(2026, m, d, 17, 0), endsAt: new Date(2026, m, d, 17, 30) },
      ]),
      ...thin.map(([m, d]) => ({
        key: "huddle",
        title: "Huddle",
        startsAt: new Date(2026, m, d, 19, 15),
        endsAt: new Date(2026, m, d, 19, 45),
      })),
    ];
    const template = learnDayTemplate(samples, target);
    expect(template.daysSeen).toBe(4);
    expect(template.blocks.map((b) => b.key)).toEqual(["dash", "lucid", "walk"]);
    // Counting one-block days, the thin days fill most of the window and
    // only the huddle survives.
    expect(learnDayTemplate(samples, target, { minBlocksPerDay: 1 }).blocks.map((b) => b.key)).toEqual([
      "huddle",
    ]);
  });
});
