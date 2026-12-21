import { describe, expect, it } from "vitest";
import { buildDayLedger, ledgerHeadline, wakingStart, type LedgerSource } from "@/lib/day-ledger";

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);
const src = (kind: LedgerSource["kind"], label: string, from: [number, number], to: [number, number]): LedgerSource => ({
  kind,
  label,
  start: at(...from),
  end: at(...to),
});

describe("buildDayLedger", () => {
  // A Sunday at home: one tracked walk, two hours at the Mac, a store run, some Instagram.
  const ledger = buildDayLedger({
    from: at(8),
    to: at(16),
    sources: [
      src("tracked", "Walk Arlo", [8, 30], [9, 0]),
      src("mac", "On the Mac: Claude 1h 40m", [9, 30], [11, 30]),
      src("tracked", "Dash", [11, 0], [11, 30]),
      src("place", "Target", [13, 0], [13, 40]),
      src("phone", "Instagram", [13, 30], [14, 0]),
    ],
  });

  it("gives every waking minute to one thing, tracked time first", () => {
    expect(ledger.segments.map((s) => `${s.kind}:${s.minutes}`)).toEqual([
      "unknown:30",
      "tracked:30",
      "unknown:30",
      "mac:90",
      "tracked:30",
      "unknown:90",
      "place:40",
      "phone:20",
      "unknown:120",
    ]);
    expect(ledger.awakeMinutes).toBe(480);
    expect(ledger.minutes).toEqual({ tracked: 60, mac: 90, place: 40, phone: 20, unknown: 270 });
  });

  it("reports the share accounted for and the share tracked", () => {
    expect(ledger.accountedPct).toBe(44);
    expect(ledger.trackedPct).toBe(13);
    expect(ledgerHeadline(ledger)).toBe("44% of today accounted for · 4h 30m unknown");
  });

  it("offers device evidence and unknown gaps, longest first", () => {
    expect(ledger.drafts.map((s) => s.label)).toEqual(["On the Mac: Claude 1h 40m", "Target"]);
    expect(ledger.gaps.map((s) => s.minutes)).toEqual([120, 90, 30, 30]);
  });

  it("swallows a sliver between two halves of the same thing", () => {
    const joined = buildDayLedger({
      from: at(9),
      to: at(11),
      sources: [src("mac", "On the Mac", [9, 0], [9, 59]), src("mac", "On the Mac", [10, 0], [11, 0])],
    });
    expect(joined.segments).toHaveLength(1);
    expect(joined.accountedPct).toBe(100);
    expect(ledgerHeadline(joined)).toBe("All of today accounted for");
    expect(ledgerHeadline(joined, "the day")).toBe("All of the day accounted for");
  });

  it("is empty before the day has begun", () => {
    const empty = buildDayLedger({ from: at(9), to: at(9), sources: [] });
    expect(empty.awakeMinutes).toBe(0);
    expect(ledgerHeadline(empty)).toBe("Nothing to show yet");
  });
});

describe("wakingStart", () => {
  const dayStart = at(0);
  it("prefers the logged wake, then the end of sleep, then the first evidence after 4 AM", () => {
    const sources = [src("phone", "Instagram", [1, 0], [1, 20]), src("tracked", "Walk Arlo", [8, 30], [9, 0])];
    expect(wakingStart({ dayStart, wake: at(6, 40), sleepEnd: at(7), sources })).toEqual(at(6, 40));
    expect(wakingStart({ dayStart, wake: null, sleepEnd: at(7), sources })).toEqual(at(7));
    expect(wakingStart({ dayStart, wake: null, sleepEnd: null, sources })).toEqual(at(8, 30));
    expect(wakingStart({ dayStart, wake: null, sleepEnd: null, sources: [] })).toBeNull();
  });
});
