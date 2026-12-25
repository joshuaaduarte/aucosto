import { describe, expect, it } from "vitest";
import { openSlots } from "@/lib/life-budget";
import { daysQuiet, orderForPush, pickPush, progressLine, pushHeadline, quietLine, type StepProject } from "@/lib/project-steps";

const now = new Date(2026, 11, 28, 18, 45); // a Monday evening
const daysAgo = (days: number) => new Date(2026, 11, 28 - days, 9, 0);

function project(name: string, patch: Partial<StepProject> = {}): StepProject {
  return {
    id: name,
    name,
    status: "active",
    nextStep: { title: `${name} step`, kind: "do", id: `${name}-1` },
    lastWorkedAt: null,
    daysUntilTarget: null,
    ...patch,
  };
}

describe("quietLine", () => {
  it("counts local days and stays silent for the last two", () => {
    expect(daysQuiet(daysAgo(12), now)).toBe(12);
    expect(quietLine(daysAgo(12), now)).toBe("No time in 12 days");
    expect(quietLine(daysAgo(2), now)).toBeNull();
    expect(quietLine(null, now)).toBe("No time logged yet");
  });
});

describe("progressLine", () => {
  const dash = { lastWorkedAt: daysAgo(12), weekMinutes: 0, timeBudgetMinutes: 420 };
  it("says it once", () => {
    const thursday = new Date(2026, 11, 31, 12);
    expect(progressLine({ ...dash, lastWorkedAt: daysAgo(12) }, thursday)).toBe("No time in 15 days · 0m of 7h this week");
    expect(progressLine({ ...dash, lastWorkedAt: thursday, weekMinutes: 30 }, thursday)).toMatch(/^Behind: 30m of 7h/);
    expect(progressLine({ ...dash, timeBudgetMinutes: null }, now)).toBe("No time in 12 days");
  });
  it("doesn't count the quiet days on a day off", () => {
    expect(progressLine(dash, now, new Set(["2026-12-28"]))).not.toContain("No time");
  });
});

describe("orderForPush", () => {
  it("leads with a close finish date, then the longest quiet one", () => {
    const list = [
      project("Dash", { lastWorkedAt: daysAgo(12) }),
      project("Move"),
      project("Skydio", { daysUntilTarget: 15, lastWorkedAt: daysAgo(3) }),
    ];
    expect(orderForPush(list, now).map((row) => row.name)).toEqual(["Skydio", "Move", "Dash"]);
  });
  it("lets one wait when it moved today or already has a time", () => {
    const list = [
      project("Skydio", { daysUntilTarget: 5 }),
      project("Dash", { lastWorkedAt: daysAgo(0) }),
      project("Move", { lastWorkedAt: daysAgo(4) }),
    ];
    expect(orderForPush(list, now, new Set(["Skydio"])).map((row) => row.name)).toEqual(["Move", "Skydio", "Dash"]);
  });
});

describe("pickPush", () => {
  const row = (name: string, view = {}, lastWorkedAt: Date | null = daysAgo(5)) => ({
    project: project(name, { lastWorkedAt }),
    view: { booked: null, running: false, workLater: false, ...view },
  });
  it("asks about the first that isn't a job task after hours", () => {
    expect(pickPush([row("Job", { workLater: true }), row("Move")], now)?.project.name).toBe("Move");
  });
  it("asks nothing once one of them is moving", () => {
    expect(pickPush([row("Move"), row("Dash", { booked: "Sat 9:00 AM" })], now)).toBeNull();
    expect(pickPush([row("Move"), row("Dash", {}, daysAgo(0))], now)).toBeNull();
  });
});

describe("pushHeadline", () => {
  it("names the step and why it's up", () => {
    expect(pushHeadline(project("Dash", { lastWorkedAt: daysAgo(12) }), now, 2)).toEqual({
      title: "Dash: Dash step",
      detail: "No time in 12 days · 2 more projects",
    });
    expect(pushHeadline(project("Skydio", { daysUntilTarget: 1, nextStep: null }), now, 0)).toEqual({
      title: "Skydio needs a next step",
      detail: "1 day left",
    });
  });
});

describe("openSlots for a work step", () => {
  it("stays inside working hours, on weekdays", () => {
    const slots = openSlots([], now, new Set(), 30, true);
    expect(slots.length).toBeGreaterThan(0);
    for (const { startsAt, endsAt } of slots) {
      expect([1, 2, 3, 4, 5]).toContain(startsAt.getDay());
      expect(startsAt.getHours()).toBeGreaterThanOrEqual(8);
      expect(endsAt.getHours() * 60 + endsAt.getMinutes()).toBeLessThanOrEqual(17 * 60 + 30);
    }
  });
});
