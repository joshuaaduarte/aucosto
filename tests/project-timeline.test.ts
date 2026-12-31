import { describe, expect, it } from "vitest";
import {
  STAGE_LIMIT,
  byNextStage,
  isDay,
  placeDay,
  placeStage,
  pushStages,
  stageDates,
  stageState,
  stagesProblem,
  timelineWindow,
  timelinesFromEvents,
} from "@/lib/project-timeline";

const stage = (name: string, start: string, end: string) => ({ name, start, end });
const event = (refId: string | null, stages: unknown, at: string) => ({ refId, meta: { stages }, at: new Date(at) });

describe("isDay", () => {
  it("takes real days only", () => {
    expect(isDay("2028-02-29")).toBe(true);
    for (const bad of ["2027-02-29", "2027-13-01", "2027-1-1", "", null]) expect(isDay(bad)).toBe(false);
  });
});

describe("stagesProblem", () => {
  it("passes good stages and an empty list", () => {
    expect(stagesProblem([])).toBeNull();
    expect(stagesProblem([stage("Build", "2027-01-10", "2027-01-10")])).toBeNull();
  });
  it("says what's wrong", () => {
    expect(stagesProblem([stage(" ", "2027-01-10", "2027-01-11")])).toMatch(/name/);
    expect(stagesProblem([stage("Build", "2027-01-10", "")])).toMatch(/both dates for Build/);
    expect(stagesProblem([stage("Build", "2027-01-10", "2027-01-09")])).toMatch(/ends before/);
    expect(stagesProblem(Array(STAGE_LIMIT + 1).fill(stage("a", "2027-01-01", "2027-01-02")))).toMatch(/Keep it/);
  });
});

describe("timelinesFromEvents", () => {
  it("keeps the newest list, earliest stage first, whatever order events come in", () => {
    const map = timelinesFromEvents([
      event("p", [stage("Build", "2027-03-07", "2027-03-14"), stage("Order", "2027-02-01", "2027-02-14")], "2027-01-02"),
      event("p", [stage("Old", "2027-01-01", "2027-01-02")], "2027-01-01"),
    ]);
    expect(map.get("p")?.map((item) => item.name)).toEqual(["Order", "Build"]);
  });
  it("clears on an empty list and drops stages it can't read", () => {
    const map = timelinesFromEvents([
      event("gone", [stage("A", "2027-01-01", "2027-01-02")], "2027-01-01"),
      event("gone", [], "2027-01-02"),
      event("odd", [{ name: 4 }, null, { name: "No dates" }, stage("Fine", "2027-01-01", "2027-01-02")], "2027-01-01"),
      event(null, [stage("A", "2027-01-01", "2027-01-02")], "2027-01-01"),
    ]);
    expect([...map.keys()]).toEqual(["odd"]);
    expect(map.get("odd")).toHaveLength(1);
  });
});

describe("pushStages", () => {
  it("moves what's ahead, stretches what's under way, leaves what's done", () => {
    const pushed = pushStages(
      [
        stage("Done", "2027-01-01", "2027-01-05"),
        stage("Now", "2027-01-08", "2027-01-20"),
        stage("Ahead", "2027-02-25", "2027-02-28"),
      ],
      "2027-01-10",
      7,
    );
    expect(pushed).toEqual([
      stage("Done", "2027-01-01", "2027-01-05"),
      stage("Now", "2027-01-08", "2027-01-27"),
      stage("Ahead", "2027-03-04", "2027-03-07"),
    ]);
  });
});

describe("timelineWindow", () => {
  it("runs from this month to the last date, over New Year", () => {
    const span = timelineWindow([stage("Build", "2027-01-17", "2027-05-02")], "2026-12-31");
    expect([span.start, span.end]).toEqual(["2026-12-01", "2027-05-31"]);
    expect(span.months.map((month) => month.label)).toEqual(["Dec", "Jan", "Feb", "Mar", "Apr", "May"]);
    expect(span.months[0]?.left).toBe(0);
  });
  it("shows at least three months, at most twelve, and two months back at most", () => {
    expect(timelineWindow([], "2027-01-10").months).toHaveLength(3);
    const long = timelineWindow([stage("Long", "2025-01-01", "2030-01-01")], "2027-03-10");
    expect(long.start).toBe("2027-01-01");
    expect(long.months).toHaveLength(12);
  });
  it("isn't stretched by stages that are over", () => {
    expect(timelineWindow([stage("Old", "2026-10-01", "2026-10-09")], "2026-12-31").start).toBe("2026-12-01");
  });
});

describe("placing", () => {
  const span = { start: "2027-01-01", end: "2027-01-10" };
  it("counts both days", () => {
    expect(placeStage(stage("a", "2027-01-01", "2027-01-10"), span)).toEqual({ left: 0, width: 100 });
    expect(placeStage(stage("a", "2027-01-03", "2027-01-03"), span)?.width).toBeCloseTo(10);
    expect(placeDay("2027-01-06", span)).toBeCloseTo(50);
  });
  it("cuts at the edges and leaves out what's outside", () => {
    expect(placeStage(stage("a", "2026-12-01", "2027-01-05"), span)).toEqual({ left: 0, width: 50 });
    expect(placeStage(stage("a", "2027-01-11", "2027-01-12"), span)).toBeNull();
  });
});

describe("words and order", () => {
  it("names dates and states", () => {
    expect(stageDates(stage("a", "2027-01-17", "2027-02-28"))).toBe("Jan 17 to Feb 28");
    expect(stageDates(stage("a", "2027-01-10", "2027-01-10"))).toBe("Jan 10");
    expect(stageState(stage("a", "2027-01-10", "2027-01-10"), "2027-01-10")).toBe("now");
    expect(stageState(stage("a", "2027-01-10", "2027-01-10"), "2027-01-11")).toBe("past");
    expect(stageState(stage("a", "2027-01-10", "2027-01-10"), "2027-01-09")).toBe("ahead");
  });
  it("puts what's next first and finished projects last", () => {
    const rows = [
      { id: "past", stages: [stage("a", "2026-01-01", "2026-01-02")] },
      { id: "later", stages: [stage("a", "2027-03-01", "2027-03-02")] },
      { id: "soon", stages: [stage("a", "2026-01-01", "2026-01-02"), stage("b", "2027-01-05", "2027-01-06")] },
    ];
    expect(byNextStage(rows, "2027-01-01").map((row) => row.id)).toEqual(["soon", "later", "past"]);
  });
});
