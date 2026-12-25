import { describe, expect, it } from "vitest";
import { bedtimeForSleep, buildHealthGuide, lastCoffeeBy, sleepFromWindow, wakeSpread, type GuideInput } from "@/lib/health-guide";
import type { HealthNight } from "@/lib/health-trends";

const targets = { bedtime: 21 * 60, wake: 4 * 60 + 30 };

function night(day: number, asleepMinutes: number | null, wakeMinute = 30): HealthNight {
  return {
    date: `2026-12-${String(day).padStart(2, "0")}`,
    bedAt: new Date(2026, 11, day - 1, 21, 0),
    wakeAt: new Date(2026, 11, day, 4, wakeMinute),
    inBedMinutes: 450,
    asleepMinutes,
    stages: null,
    source: "apple_health",
  };
}

const base: GuideInput = { nights: [], steps: [], sessionsLast7: [], coffees: [], targets };
const row = (input: Partial<GuideInput>, id: string) => buildHealthGuide({ ...base, ...input }).find((r) => r.id === id)!;

describe("bedtime math", () => {
  it("turns time in bed into likely sleep", () => {
    expect(sleepFromWindow(targets.bedtime, targets.wake)).toEqual({ inBed: 450, low: 385, high: 430 });
    expect(bedtimeForSleep(targets.wake)).toBe(20 * 60 + 45);
  });
  it("puts the last coffee about nine hours before bed", () => {
    expect(lastCoffeeBy(21 * 60)).toBe(12 * 60);
    expect(lastCoffeeBy(23 * 60 + 30)).toBe(14 * 60 + 30);
  });
});

describe("buildHealthGuide", () => {
  it("says nothing about days it hasn't seen", () => {
    const rows = buildHealthGuide(base).filter((r) => r.id !== "bedtime");
    expect(rows.every((r) => r.status === "unknown" && r.next === null)).toBe(true);
  });

  it("names the bedtime that fits 7 hours, and is quiet when the window is long enough", () => {
    expect(row({}, "bedtime").next).toBe("For 7 hours most nights, be in bed by about 8:45 PM, or get up 15m later.");
    expect(row({ targets: { bedtime: 20 * 60 + 30, wake: 270 } }, "bedtime")).toMatchObject({ status: "there", next: null });
  });

  it("averages sleep and warns when nights aren't measured", () => {
    const measured = row({ nights: [night(1, 430), night(2, 400), night(3, 440)] }, "sleep-length");
    expect(measured.status).toBe("there");
    expect(measured.yours).toBe("7h 3m on average, 7 hours or more on 2 of 3 nights.");
    expect(row({ nights: [night(1, null), night(2, 430), night(3, 430)] }, "sleep-length").yours).toContain("probably lower");
  });

  it("measures how steady the wake time is", () => {
    expect(wakeSpread([1, 2, 3].map((d) => night(d, 400).wakeAt))).toBeNull();
    expect(row({ nights: [1, 2, 3, 4, 5].map((d) => night(d, 400)) }, "steady-sleep").status).toBe("there");
    const late = [1, 2, 3, 4, 5, 6].map((d) => (d % 2 ? night(d, 400) : { ...night(d, 400), wakeAt: new Date(2026, 11, d, 7, 30) }));
    expect(row({ nights: late }, "steady-sleep")).toMatchObject({ status: "short", yours: "Usually within 1h 30m of your average." });
  });

  it("turns a step gap into minutes of walking", () => {
    expect(row({ steps: [5000, 5000, 5000, null] }, "steps").next).toBe("About 20 more minutes of walking a day gets there.");
    expect(row({ steps: [8000, 7000, 7500] }, "steps").status).toBe("there");
  });

  it("asks for strength before minutes, and doesn't count stretching", () => {
    const at = (day: number) => new Date(2026, 11, day, 6);
    const walks = { group: "walk" as const, minutes: 160, startsAt: at(20) };
    expect(row({ sessionsLast7: [walks, { group: "mobility", minutes: 30, startsAt: at(21) }] }, "movement")).toMatchObject({
      status: "short",
      yours: "2h 40m of walks and cardio, 0 strength days in the last 7 days.",
      next: "2 more strength days is the gap to close first.",
    });
    const lifts = [21, 23].map((day) => ({ group: "strength" as const, minutes: 30, startsAt: at(day) }));
    expect(row({ sessionsLast7: [walks, ...lifts] }, "movement").status).toBe("there");
  });

  it("counts coffees after the cut-off", () => {
    const coffees = [new Date(2026, 11, 20, 7), new Date(2026, 11, 20, 15)];
    expect(row({ coffees }, "coffee")).toMatchObject({ status: "short", label: "Last coffee by 12:00 PM", yours: "1 of 2 logged was later than that." });
  });
});
