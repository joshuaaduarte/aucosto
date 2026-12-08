import { describe, expect, it } from "vitest";
import {
  buildAgenda,
  buildMonthGrid,
  monthGridRange,
  monthParam,
  parseMonthParam,
  shiftMonth,
  type MonthItem,
} from "@/app/app/calendar/_lib/month";

const item = (over: Partial<MonthItem>): MonthItem => ({
  id: "a",
  title: "Dash",
  startsAt: new Date(2026, 11, 8, 9),
  endsAt: new Date(2026, 11, 8, 10),
  allDay: false,
  color: "#000",
  linked: null,
  ...over,
});

describe("month grid", () => {
  it("covers Monday-first whole weeks", () => {
    const range = monthGridRange(new Date(2026, 11, 1));
    expect(range.from.getDay()).toBe(1);
    expect(range.days % 7).toBe(0);
    // Dec 2026: Tue 1st → Mon Nov 30; Thu 31st → Sun Jan 3.
    expect(range.from.toLocaleDateString("en-CA")).toBe("2026-11-30");
    expect(range.days).toBe(35);
  });

  it("puts items on every day they touch and counts the overflow", () => {
    const now = new Date(2026, 11, 8, 12);
    const grid = buildMonthGrid(
      new Date(2026, 11, 1),
      [
        item({ id: "trip", title: "Texas", allDay: true, startsAt: new Date(2026, 11, 22), endsAt: new Date(2026, 11, 25) }),
        item({ id: "1" }),
        item({ id: "2" }),
        item({ id: "3" }),
        item({ id: "4" }),
      ],
      now,
    );
    const cells = grid.flat();
    const dec8 = cells.find((cell) => cell.key === "2026-12-08");
    expect(dec8?.isToday).toBe(true);
    expect(dec8?.items).toHaveLength(3);
    expect(dec8?.more).toBe(1);
    const tripDays = cells.filter((cell) => cell.items.some((i) => i.id === "trip")).map((cell) => cell.key);
    expect(tripDays).toEqual(["2026-12-22", "2026-12-23", "2026-12-24"]);
    expect(cells.find((cell) => cell.key === "2026-11-30")?.inMonth).toBe(false);
  });

  it("parses and shifts the month param", () => {
    const now = new Date(2026, 11, 8);
    expect(monthParam(parseMonthParam("2027-01", now))).toBe("2027-01");
    expect(monthParam(parseMonthParam("nope", now))).toBe("2026-12");
    expect(monthParam(shiftMonth(new Date(2026, 11, 1), 1))).toBe("2027-01");
  });
});

describe("agenda", () => {
  it("lists upcoming days with something on them, today first", () => {
    const now = new Date(2026, 11, 8, 12);
    const agenda = buildAgenda(
      [
        item({ id: "past", startsAt: new Date(2026, 11, 7, 9), endsAt: new Date(2026, 11, 7, 10) }),
        item({ id: "today" }),
        item({ id: "tomorrow", startsAt: new Date(2026, 11, 9, 9), endsAt: new Date(2026, 11, 9, 10) }),
      ],
      now,
    );
    expect(agenda.map((day) => day.label)).toEqual(["Today", "Tomorrow"]);
    expect(agenda[0]?.items.map((i) => i.id)).toEqual(["today"]);
  });
});
