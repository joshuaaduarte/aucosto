import { describe, expect, it } from "vitest";
import {
  DEFAULT_REST_MENU,
  LOW_DAY_STEPS,
  cleanRestMenu,
  declinedLowDay,
  lowDayOffer,
  lowDayStateFor,
  restMenuFrom,
  restPickForDay,
} from "@/lib/low-day";

const at = (iso: string) => new Date(iso);

describe("lowDayStateFor", () => {
  it("is off with no events", () => {
    const state = lowDayStateFor("2026-12-19", [], []);
    expect(state.on).toBe(false);
    expect(state.done.size).toBe(0);
  });

  it("takes the newest switch for the day and ignores other days", () => {
    const sets = [
      { at: at("2026-12-19T15:00:00Z"), meta: { day: "2026-12-19", on: true } },
      { at: at("2026-12-19T16:00:00Z"), meta: { day: "2026-12-19", on: false } },
      { at: at("2026-12-19T17:00:00Z"), meta: { day: "2026-12-19", on: true } },
      { at: at("2026-12-19T18:00:00Z"), meta: { day: "2026-12-18", on: false } },
    ];
    expect(lowDayStateFor("2026-12-19", sets, []).on).toBe(true);
  });

  it("keeps the newest tick per step and marks the day complete", () => {
    const steps = LOW_DAY_STEPS.map((step, i) => ({
      at: at(`2026-12-19T1${i}:00:00Z`),
      meta: { day: "2026-12-19", step: step.key, done: true },
    }));
    steps.push({ at: at("2026-12-19T19:00:00Z"), meta: { day: "2026-12-19", step: "coffee", done: false } });
    const partial = lowDayStateFor("2026-12-19", [], steps);
    expect(partial.done.has("coffee")).toBe(false);
    expect(partial.complete).toBe(false);
    const full = lowDayStateFor("2026-12-19", [], steps.slice(0, -1));
    expect(full.complete).toBe(true);
  });

  it("ignores unknown steps", () => {
    const state = lowDayStateFor("2026-12-19", [], [
      { at: at("2026-12-19T10:00:00Z"), meta: { day: "2026-12-19", step: "nap", done: true } },
    ]);
    expect(state.done.size).toBe(0);
  });
});

describe("lowDayOffer", () => {
  const off = { on: false, done: new Set<string>(), complete: false };
  it("offers after under 6 hours of sleep", () => {
    const offer = lowDayOffer({ sleepMinutes: 310, state: off, declinedToday: false, resting: false });
    expect(offer?.line).toContain("5h 10m");
  });
  it("stays quiet after enough sleep, unknown sleep, a no, a rest day or when already on", () => {
    expect(lowDayOffer({ sleepMinutes: 400, state: off, declinedToday: false, resting: false })).toBeNull();
    expect(lowDayOffer({ sleepMinutes: null, state: off, declinedToday: false, resting: false })).toBeNull();
    expect(lowDayOffer({ sleepMinutes: 300, state: off, declinedToday: true, resting: false })).toBeNull();
    expect(lowDayOffer({ sleepMinutes: 300, state: off, declinedToday: false, resting: true })).toBeNull();
    expect(
      lowDayOffer({ sleepMinutes: 300, state: { ...off, on: true }, declinedToday: false, resting: false }),
    ).toBeNull();
  });
});

describe("declinedLowDay", () => {
  it("is true only when the newest switch today is off", () => {
    const sets = [
      { at: at("2026-12-19T15:00:00Z"), meta: { day: "2026-12-19", on: false } },
    ];
    expect(declinedLowDay("2026-12-19", sets)).toBe(true);
    expect(
      declinedLowDay("2026-12-19", [...sets, { at: at("2026-12-19T16:00:00Z"), meta: { day: "2026-12-19", on: true } }]),
    ).toBe(false);
    expect(declinedLowDay("2026-12-19", [])).toBe(false);
  });
});

describe("rest menu", () => {
  it("defaults when nothing is saved", () => {
    expect(restMenuFrom([])).toEqual([...DEFAULT_REST_MENU]);
  });
  it("uses the newest saved menu", () => {
    const menu = restMenuFrom([
      { at: at("2026-12-01T00:00:00Z"), meta: { items: ["Old"] } },
      { at: at("2026-12-02T00:00:00Z"), meta: { items: ["Hike", "Sauna"] } },
    ]);
    expect(menu).toEqual(["Hike", "Sauna"]);
  });
  it("cleans blanks, duplicates and long lists", () => {
    const items = cleanRestMenu([" Hike ", "hike", "", "  ", ...Array.from({ length: 12 }, (_, i) => `Item ${i}`)]);
    expect(items[0]).toBe("Hike");
    expect(items.length).toBe(8);
  });
  it("rotates the pick by day", () => {
    const menu = ["A", "B", "C"];
    expect(restPickForDay(menu, "2026-12-19")).not.toBe(restPickForDay(menu, "2026-12-20"));
    expect(restPickForDay([], "2026-12-19")).toBeNull();
  });
});
