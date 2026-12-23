import { describe, expect, it } from "vitest";
import { buildDayLedger, type LedgerSource } from "@/lib/day-ledger";
import { buildWeekLedger, daysEnding, weekLedgerChange, weekLedgerHeadline } from "@/lib/week-ledger";

const day = (d: number, sources: Array<[LedgerSource["kind"], string, number, number, string?]>) => ({
  key: `2026-12-${d}`,
  ledger: buildDayLedger({
    from: new Date(2026, 11, d, 8),
    to: new Date(2026, 11, d, 18),
    sources: sources.map(([kind, label, from, to, category]) => ({
      kind,
      label,
      category,
      start: new Date(2026, 11, d, from),
      end: new Date(2026, 11, d, to),
    })),
  }),
});

const week = buildWeekLedger([
  day(18, [["tracked", "Dash: PRs", 8, 10, "Dash"], ["phone", "Instagram", 9, 13]]),
  day(19, [["tracked", "Dash work", 8, 9, "dash"], ["mac", "On the Mac: Claude", 10, 12], ["phone", "Instagram", 12, 14]]),
  day(20, [["mac", "On the Mac: Chrome", 8, 9], ["place", "Target", 9, 10]]),
  { key: "2026-12-21", ledger: null },
]);

describe("buildWeekLedger", () => {
  it("adds up days and counts every minute once", () => {
    expect(week.days).toHaveLength(3);
    expect(week.awakeMinutes).toBe(1800);
    expect(week.minutes).toEqual({ tracked: 180, mac: 180, place: 60, phone: 300, unknown: 1080 });
    expect(Object.values(week.minutes).reduce((a, b) => a + b, 0)).toBe(week.awakeMinutes);
    expect(week.accountedPct).toBe(40);
  });

  it("ranks what the time went to, one line per category, app, or the Mac", () => {
    expect(week.items.map((item) => [item.label, item.minutes])).toEqual([
      ["Instagram", 300],
      ["Dash", 180],
      ["On the Mac", 180],
      ["Target", 60],
    ]);
  });

  it("groups uncategorized time by its first words", () => {
    const loose = buildWeekLedger([day(18, [["tracked", "Dash: PRs", 8, 10], ["tracked", "Dash (evening)", 11, 12], ["tracked", "Read", 13, 14]])]);
    expect(loose.items.map((item) => [item.label, item.minutes])).toEqual([["Dash", 180], ["Read", 60]]);
  });

  it("says it in words", () => {
    expect(weekLedgerHeadline(week)).toBe("40% accounted for · 18h unknown");
    expect(weekLedgerHeadline(buildWeekLedger([]))).toBe("Nothing recorded yet");
    expect(weekLedgerChange(week, buildWeekLedger([]))).toBeNull();
    expect(weekLedgerChange(week, week)).toBe("Same as the week before");
    const better = { ...week, accountedPct: 55 };
    expect(weekLedgerChange(better, week)).toBe("Up from 40% the week before");
    expect(weekLedgerChange(week, better)).toBe("Down from 55% the week before");
  });
});

describe("daysEnding", () => {
  it("lists local days, oldest first, across a month edge", () => {
    expect(daysEnding(new Date(2027, 0, 2, 15), 4).map((d) => d.toLocaleDateString("en-CA"))).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });
});
