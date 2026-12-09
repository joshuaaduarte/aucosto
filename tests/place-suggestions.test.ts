import { describe, expect, it } from "vitest";
import { metersBetween, suggestPlaces, suggestionDetail, type Stay } from "@/lib/place-suggestions";

// Mon Dec 7 2026 … server tests run in America/Los_Angeles (vitest config).
const at = (day: number, hhmm: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00`);
const HOME = { latitude: 37.55, longitude: -121.98 };
const OFFICE = { latitude: 37.5, longitude: -122.03 };
const CAFE = { latitude: 37.56, longitude: -122.0 };
const stay = (spot: { latitude: number; longitude: number }, from: Date, to: Date | null, saved = false): Stay => ({
  ...spot,
  arrivedAt: from,
  departedAt: to,
  saved,
});
const NOW = at(9, "20:00");
const week: Stay[] = [
  stay(HOME, at(6, "19:00"), at(7, "07:40")),
  stay(OFFICE, at(7, "08:15"), at(7, "17:05")),
  stay(CAFE, at(7, "17:20"), at(7, "18:00")),
  stay({ latitude: HOME.latitude + 0.0004, longitude: HOME.longitude }, at(7, "18:20"), at(8, "07:45")),
  stay(OFFICE, at(8, "08:20"), at(8, "16:50")),
  stay(CAFE, at(8, "17:05"), at(8, "17:45")),
  stay({ latitude: 37.7, longitude: -122.2 }, at(8, "18:30"), at(8, "19:00")),
  stay(HOME, at(8, "19:30"), null),
];

describe("suggestPlaces", () => {
  it("finds Home by nights, Work by weekday hours, and a regular stop", () => {
    const found = suggestPlaces({ stays: week, now: NOW, savedNames: [] });
    expect(found.map((item) => item.kind)).toEqual(["home", "work", "other"]);
    expect(found[0]).toMatchObject({ name: "Home", visits: 3, starts: null });
    expect(found[1]).toMatchObject({ name: "Work", days: 2, starts: { label: "Work", category: "work" } });
    expect(found[2]).toMatchObject({ name: null, visits: 2 });
    expect(metersBetween(found[0]!, HOME)).toBeLessThan(60);
  });

  it("leaves out a one-off stop", () => {
    const found = suggestPlaces({ stays: week, now: NOW, savedNames: [] });
    expect(found.some((item) => Math.abs(item.latitude - 37.7) < 0.01)).toBe(false);
  });

  it("skips spots already saved and names already used", () => {
    const saved = week.map((item) =>
      metersBetween(item, HOME) < 150 || metersBetween(item, OFFICE) < 150 ? { ...item, saved: true } : item,
    );
    const found = suggestPlaces({ stays: saved, now: NOW, savedNames: ["Home", "Office"] });
    expect(found.map((item) => item.kind)).toEqual(["other"]);
  });

  it("doesn't call the office Home when Home is saved under another name", () => {
    const saved = week.map((item) => (metersBetween(item, HOME) < 150 ? { ...item, saved: true } : item));
    const found = suggestPlaces({ stays: saved, now: NOW, savedNames: ["Apartment"] });
    expect(found.map((item) => item.name)).toEqual(["Work", null]);
  });

  it("remembers Not now", () => {
    const first = suggestPlaces({ stays: week, now: NOW, savedNames: [] });
    const found = suggestPlaces({ stays: week, now: NOW, savedNames: [], dismissed: [first[1]!.key] });
    expect(found.map((item) => item.kind)).toEqual(["home", "other"]);
  });

  it("needs a real night before guessing Home", () => {
    const found = suggestPlaces({ stays: [stay(HOME, at(9, "18:00"), null)], now: NOW, savedNames: [] });
    expect(found).toEqual([]);
  });

  it("describes a suggestion", () => {
    const [, work] = suggestPlaces({ stays: week, now: NOW, savedNames: [] });
    expect(suggestionDetail(work!)).toBe("2 stays on 2 days, 17h 20m");
  });
});
