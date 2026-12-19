import { describe, expect, it } from "vitest";
import { deadlinesHeadline, deadlinesView, whenLabel } from "@/lib/deadlines";

const now = new Date(2026, 11, 19, 10, 0, 0);
const day = (offset: number) => new Date(2026, 11, 19 + offset, 12, 0, 0);

describe("deadlinesView", () => {
  it("lists Now and ongoing projects with dates, nearest first, and flags undated Now projects", () => {
    const view = deadlinesView(
      [
        { id: "a", name: "Dash demo", status: "active", targetDate: day(12) },
        { id: "b", name: "Move", status: "final_push", targetDate: day(3) },
        { id: "c", name: "Garden", status: "paused", targetDate: day(5) },
        { id: "d", name: "Skydio", status: "active", targetDate: null },
        { id: "e", name: "Old", status: "done", targetDate: day(2) },
        { id: "f", name: "Far", status: "active", targetDate: day(400) },
      ],
      now,
    );
    expect(view.rows.map((row) => row.name)).toEqual(["Move", "Dash demo"]);
    expect(view.rows[0]!.when).toBe("in 3 days");
    expect(view.undated).toEqual([{ id: "d", name: "Skydio" }]);
    expect(deadlinesHeadline(view)).toBe("Move is due in 3 days");
  });

  it("says when a date has passed", () => {
    const view = deadlinesView([{ id: "a", name: "Specs", status: "active", targetDate: day(-2) }], now);
    expect(view.rows[0]!.overdue).toBe(true);
    expect(deadlinesHeadline(view)).toBe("Specs was due 2 days ago");
  });

  it("nudges when nothing has a date", () => {
    const view = deadlinesView([{ id: "a", name: "Dash", status: "active", targetDate: null }], now);
    expect(deadlinesHeadline(view)).toBe("Dash has no deadline");
    expect(deadlinesHeadline(deadlinesView([], now))).toBeNull();
  });
});

describe("whenLabel", () => {
  it("reads naturally", () => {
    expect(whenLabel(0)).toBe("today");
    expect(whenLabel(1)).toBe("tomorrow");
    expect(whenLabel(20)).toBe("in 3 weeks");
    expect(whenLabel(90)).toBe("in 3 months");
  });
});
