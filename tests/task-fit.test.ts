import { describe, expect, it } from "vitest";
import {
  checkFitWindows,
  fitMinutes,
  fitTasksIntoDay,
  fitWindow,
  tasksToFit,
} from "@/lib/task-fit";

const at = (hhmm: string, day = "2026-12-09") => new Date(`${day}T${hhmm}:00`);
const day = at("00:00");
const task = (id: string, minutes = 30) => ({
  id,
  title: id,
  estimatedMinutes: null,
  minutes,
  source: "default" as const,
});
const time = (date: Date) => date.toTimeString().slice(0, 5);

describe("tasksToFit", () => {
  it("keeps open Today tasks without a block today", () => {
    const items = [
      { id: "a", title: "a", estimatedMinutes: null, lane: "today", status: "ready" },
      { id: "b", title: "b", estimatedMinutes: null, lane: "next", status: "ready" },
      { id: "c", title: "c", estimatedMinutes: null, lane: "today", status: "done" },
      { id: "d", title: "d", estimatedMinutes: null, lane: "today", status: "waiting" },
      { id: "e", title: "e", estimatedMinutes: null, lane: "today", status: "scheduled" },
      { id: "f", title: "f", estimatedMinutes: null, lane: "today", status: "in_progress" },
    ];
    expect(tasksToFit(items, new Set(["e"])).map((item) => item.id)).toEqual(["a", "f"]);
  });
});

describe("fitMinutes", () => {
  it("prefers the estimate, then history, then 30", () => {
    expect(fitMinutes(45, 20)).toEqual({ minutes: 45, source: "estimate" });
    expect(fitMinutes(null, 20)).toEqual({ minutes: 20, source: "history" });
    expect(fitMinutes(null, null)).toEqual({ minutes: 30, source: "default" });
  });
  it("clamps to 10 minutes–4 hours", () => {
    expect(fitMinutes(5, null).minutes).toBe(10);
    expect(fitMinutes(300, null).minutes).toBe(240);
    expect(fitMinutes(null, 180).minutes).toBe(180);
  });

  it("plans from the long end: the longer of estimate and history", () => {
    expect(fitMinutes(30, 50)).toEqual({ minutes: 50, source: "history" });
    expect(fitMinutes(30, 50, { safeMinutes: 70 })).toEqual({ minutes: 70, source: "safe" });
    expect(fitMinutes(90, 50, { safeMinutes: 70 })).toEqual({ minutes: 90, source: "estimate" });
  });

  it("pads a guessed work task by a quarter, never its history", () => {
    expect(fitMinutes(60, null, { work: true })).toEqual({ minutes: 75, source: "estimate" });
    expect(fitMinutes(null, null, { work: true })).toEqual({ minutes: 40, source: "default" });
    expect(fitMinutes(null, 60, { work: true })).toEqual({ minutes: 60, source: "history" });
  });
});

describe("fitWindow", () => {
  it("starts today at now rounded up to five minutes", () => {
    expect(time(fitWindow(day, at("10:02")).startAt!)).toBe("10:05");
    expect(time(fitWindow(day, at("10:05")).startAt!)).toBe("10:05");
  });
  it("never starts before 6:00", () => {
    expect(time(fitWindow(day, at("04:12")).startAt!)).toBe("06:00");
  });
  it("starts a future day at 8:00 and refuses past days", () => {
    expect(time(fitWindow(at("00:00", "2026-12-10"), at("15:00")).startAt!)).toBe("08:00");
    expect(fitWindow(at("00:00", "2026-12-08"), at("15:00")).startAt).toBeNull();
  });
  it("has no start once the day end has passed", () => {
    expect(fitWindow(day, at("20:40")).startAt).toBeNull();
  });
});

describe("fitTasksIntoDay", () => {
  it("places first-fit with a buffer after busy windows", () => {
    const result = fitTasksIntoDay({
      tasks: [task("a", 45), task("b", 30), task("c", 20)],
      busy: [
        { startsAt: at("10:30"), endsAt: at("11:00") },
        { startsAt: at("11:40"), endsAt: at("12:30") },
      ],
      day,
      now: at("10:01"),
    });
    // a (45m) doesn't fit 10:05–10:30; first slot is 11:05 after the buffer,
    // but 11:05+45 runs into 11:40, so it goes after 12:30 + 5.
    expect(result.placed.map((p) => [p.taskId, time(p.startsAt), time(p.endsAt)])).toEqual([
      ["a", "12:35", "13:20"],
      ["b", "11:05", "11:35"],
      ["c", "10:05", "10:25"],
    ]);
    expect(result.unplaced).toEqual([]);
  });

  it("never overlaps placed drafts and keeps a buffer between them", () => {
    const result = fitTasksIntoDay({
      tasks: [task("a", 30), task("b", 30)],
      busy: [],
      day,
      now: at("09:00"),
    });
    expect(result.placed.map((p) => time(p.startsAt))).toEqual(["09:00", "09:35"]);
  });

  it("reports tasks that don't fit before 20:30", () => {
    const result = fitTasksIntoDay({
      tasks: [task("a", 60), task("b", 20)],
      busy: [],
      day,
      now: at("19:52"),
    });
    expect(result.placed.map((p) => p.taskId)).toEqual(["b"]);
    expect(result.unplaced).toEqual([{ taskId: "a", title: "a", minutes: 60, reason: "no_room" }]);
  });

  it("places at most six and marks the rest", () => {
    const tasks = Array.from({ length: 8 }, (_, i) => task(`t${i}`, 10));
    const result = fitTasksIntoDay({ tasks, busy: [], day, now: at("08:00") });
    expect(result.placed).toHaveLength(6);
    expect(result.unplaced.map((u) => [u.taskId, u.reason])).toEqual([
      ["t6", "limit"],
      ["t7", "limit"],
    ]);
  });

  it("says the day is over when there's no start", () => {
    const result = fitTasksIntoDay({ tasks: [task("a")], busy: [], day, now: at("21:00") });
    expect(result.placed).toEqual([]);
    expect(result.unplaced[0]!.reason).toBe("day_over");
  });

  it("treats a running timer as busy until now", () => {
    const result = fitTasksIntoDay({
      tasks: [task("a")],
      busy: [{ startsAt: at("09:30"), endsAt: at("10:00") }],
      day,
      now: at("10:00"),
    });
    expect(time(result.placed[0]!.startsAt)).toBe("10:05");
  });

  it("is deterministic", () => {
    const input = {
      tasks: [task("a", 25), task("b", 50), task("c", 15)],
      busy: [{ startsAt: at("13:00"), endsAt: at("14:00") }],
      day,
      now: at("12:13"),
    };
    expect(fitTasksIntoDay(input)).toEqual(fitTasksIntoDay(input));
  });
});

describe("checkFitWindows", () => {
  it("accepts clean windows", () => {
    expect(
      checkFitWindows([{ startsAt: at("10:00"), endsAt: at("10:30") }], [], day),
    ).toBeNull();
  });
  it("refuses overlap with busy time or each other", () => {
    expect(
      checkFitWindows(
        [{ startsAt: at("10:00"), endsAt: at("10:30") }],
        [{ startsAt: at("10:15"), endsAt: at("11:00") }],
        day,
      ),
    ).toMatch(/changed/);
    expect(
      checkFitWindows(
        [
          { startsAt: at("10:00"), endsAt: at("10:30") },
          { startsAt: at("10:20"), endsAt: at("10:40") },
        ],
        [],
        day,
      ),
    ).toMatch(/changed/);
  });
  it("refuses other days and odd lengths", () => {
    expect(
      checkFitWindows([{ startsAt: at("10:00", "2026-12-10"), endsAt: at("10:30", "2026-12-10") }], [], day),
    ).toMatch(/another day/);
    expect(checkFitWindows([{ startsAt: at("10:00"), endsAt: at("13:00") }], [], day)).toMatch(/look right/);
  });
});
