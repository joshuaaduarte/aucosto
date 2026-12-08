import { describe, expect, it } from "vitest";
import { nextWeekDays, reviewProjects, reviewWeekFor } from "@/lib/weekly-review";

const week = reviewWeekFor(new Date(2026, 11, 13, 10)); // Sunday: Dec 7–13 so far
const at = (d: number, h: number) => new Date(2026, 11, d, h);

describe("reviewProjects", () => {
  const projects = [
    { id: "dash", name: "Dash", status: "active", timeBudgetMinutes: 420, nextAction: "Define MVP" },
    { id: "move", name: "Move", status: "final_push", timeBudgetMinutes: null, nextAction: null },
    { id: "garden", name: "Garden", status: "ongoing", timeBudgetMinutes: null, nextAction: null },
  ];
  it("covers only Now projects with hours, budget, slots and flags", () => {
    const rows = reviewProjects(
      projects,
      [
        { projectId: "dash", startedAt: at(8, 5), endedAt: at(8, 7) },
        { projectId: "dash", startedAt: at(6, 23), endedAt: at(7, 1) }, // clipped to 1h
        { projectId: "dash", startedAt: at(9, 5), endedAt: null }, // running: ignored
        { projectId: null, startedAt: at(9, 5), endedAt: at(9, 6) },
      ],
      [{ projectId: "dash", startsAt: at(15, 5), endsAt: at(15, 6) }],
      week,
    );
    expect(rows.map((r) => r.id)).toEqual(["dash", "move"]);
    const dash = rows[0]!;
    expect(dash.minutes).toBe(180);
    expect(dash.budgetMinutes).toBe(420);
    expect(dash.slotCount).toBe(1);
    expect(dash.flags).toEqual(["Booked slots cover under half the budget"]);
    expect(rows[1]!.flags).toEqual(["No next step", "No time logged"]);
  });
  it("flags going well over budget", () => {
    const rows = reviewProjects(
      [{ id: "d", name: "D", status: "active", timeBudgetMinutes: 60, nextAction: "x" }],
      [{ projectId: "d", startedAt: at(8, 5), endedAt: at(8, 7) }],
      [],
      week,
    );
    expect(rows[0]!.flags).toContain("Over budget");
  });
});

describe("nextWeekDays", () => {
  it("lists the seven days after the reviewed week", () => {
    const days = nextWeekDays(week);
    expect(days).toHaveLength(7);
    expect(days[0]!.value).toBe("2026-12-14");
    expect(days[6]!.value).toBe("2026-12-20");
  });
});
