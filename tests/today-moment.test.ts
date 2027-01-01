import { describe, expect, it } from "vitest";
import { arrangeForYou, dayMoment, orderGlance } from "@/app/app/_lib/today-moment";
import { navSection } from "@/app/app/_components/nav-model";
import { hourTurned } from "@/lib/live-refresh";

describe("dayMoment", () => {
  const at = (hour: number, more = {}) => dayMoment({ hour, morningCompleted: false, blocksLeft: true, ...more });
  it("is morning from 4 until the check-in is done or 11", () => {
    expect([3, 4, 10, 11].map((h) => at(h))).toEqual(["day", "morning", "morning", "day"]);
    expect(at(7, { morningCompleted: true })).toBe("day");
  });
  it("waits for the last block before the evening, until 8 PM", () => {
    expect(at(18)).toBe("day");
    expect(at(18, { blocksLeft: false })).toBe("evening");
    expect(at(17, { blocksLeft: false })).toBe("day");
    expect(at(20)).toBe("evening");
  });
});

describe("orderGlance", () => {
  const tiles = ["time", "habits", "streak", "health", "phone", "finance"].map((key) => ({ key }));
  const first = (moment: "morning" | "day" | "evening") => orderGlance(tiles, moment).slice(0, 3).map((t) => t.key);
  it("puts the numbers for the hour first and keeps every tile", () => {
    expect(first("morning")).toEqual(["health", "habits", "streak"]);
    expect(first("day")).toEqual(["time", "habits", "phone"]);
    expect(orderGlance(tiles, "evening")).toHaveLength(6);
  });
});

describe("arrangeForYou", () => {
  const items = [
    { key: "confirm", needsAnswer: true },
    { key: "reflect-yesterday" },
    { key: "review" },
    { key: "project-steps" },
    { key: "project-tools", needsAnswer: true },
    { key: "goals" },
    { key: "sleep", needsAnswer: true },
    { key: "plan-2027-01-05", needsAnswer: true },
  ];
  const keys = (moment: "morning" | "day" | "evening", dayOff = false) =>
    arrangeForYou(items, { moment, dayOff }).shown.map((i) => i.key);

  it("shows what fits the hour, questions first", () => {
    expect(keys("morning")).toEqual(["sleep", "plan-2027-01-05", "reflect-yesterday", "project-steps"]);
    expect(keys("evening")).toEqual(["confirm", "plan-2027-01-05", "review", "project-tools"]);
  });
  it("lets work asks wait on a day off", () => {
    expect(keys("day")).toContain("project-tools");
    expect(keys("day", true)).toEqual(["confirm", "sleep", "plan-2027-01-05", "review"]);
  });
  it("loses nothing, and doesn't fold a single leftover", () => {
    const all = arrangeForYou(items, { moment: "day", dayOff: false });
    expect([...all.shown, ...all.rest].map((i) => i.key).sort()).toEqual(items.map((i) => i.key).sort());
    expect(arrangeForYou(items.slice(0, 5), { moment: "day", dayOff: false }).rest).toEqual([]);
  });
});

describe("the phone's top bar and refresh", () => {
  it("names the page a path belongs to", () => {
    expect(["/app", "/app/do", "/app/projects/x", "/app/settings", "/app/assistant"].map((p) => navSection(p).label)).toEqual([
      "Today",
      "Do List",
      "Projects",
      "Settings",
      "Assistant",
    ]);
  });
  it("notices the hour turning, also across days", () => {
    const at = (d: number, h: number, m: number) => new Date(2027, 0, d, h, m).getTime();
    expect(hourTurned(at(4, 7, 5), at(4, 7, 55))).toBe(false);
    expect(hourTurned(at(4, 7, 55), at(4, 8, 1))).toBe(true);
    expect(hourTurned(at(4, 7, 5), at(5, 7, 5))).toBe(true);
  });
});
