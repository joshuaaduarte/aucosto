import { describe, expect, it } from "vitest";
import { restDaysFromEvents } from "@/lib/app-streak";
import { TRIP_REMOVED_EVENT, TRIP_SAVED_EVENT, isDateKey, leadTrip, tripDatesProblem, tripDays, tripOn, tripRange, tripWhen, tripsFromEvents } from "@/lib/trips";

const saved = (refId: string, meta: object) => ({ type: TRIP_SAVED_EVENT, refId, meta });
const texas = { name: "Texas", startOn: "2026-12-21", endOn: "2027-01-03", zone: "America/Chicago" };

describe("trips", () => {
  it("keeps the newest save and drops removed or broken ones", () => {
    const trips = tripsFromEvents([
      saved("a", texas),
      saved("b", { name: "Reno", startOn: "2026-12-01", endOn: "2026-12-02" }),
      saved("c", { name: "Bad", startOn: "2026-02-30", endOn: "2026-03-01" }),
      saved("a", { ...texas, endOn: "2027-01-04", budgetCents: 150000 }),
      { type: TRIP_REMOVED_EVENT, refId: "b", meta: null },
    ]);
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ endOn: "2027-01-04", budgetCents: 150000, zone: "America/Chicago" });
  });

  it("covers both ends, across a new year", () => {
    const days = tripDays(texas);
    expect(days).toHaveLength(14);
    expect(days[0]).toBe("2026-12-21");
    expect(days.at(-1)).toBe("2027-01-03");
    const [trip] = tripsFromEvents([saved("a", texas)]);
    expect(tripOn([trip!], "2027-01-03")).toBeTruthy();
    expect(tripOn([trip!], "2027-01-04")).toBeNull();
    expect(leadTrip([trip!], "2027-01-04")).toBeNull();
    expect(leadTrip([trip!], "2026-12-01")?.name).toBe("Texas");
  });

  it("says when", () => {
    const [trip] = tripsFromEvents([saved("a", texas)]);
    expect(tripWhen(trip!, "2026-12-18")).toBe("Starts in 3 days");
    expect(tripWhen(trip!, "2026-12-20")).toBe("Starts tomorrow");
    expect(tripWhen(trip!, "2026-12-21")).toBe("Starts today");
    expect(tripWhen(trip!, "2026-12-23")).toBe("Day 3 of 14");
    expect(tripWhen(trip!, "2027-01-03")).toBe("Last day");
    expect(tripRange(trip!)).toBe("Dec 21 to Jan 3");
  });

  it("checks dates", () => {
    expect(isDateKey("2026-02-30")).toBe(false);
    expect(tripDatesProblem("2026-12-05", "2026-12-01")).toMatch(/before it starts/);
    expect(tripDatesProblem("2026-01-01", "2026-12-01")).toMatch(/up to/);
    expect(tripDatesProblem("2026-12-05", "2026-12-05")).toBeNull();
  });

  it("makes trip days rest days that can still be switched off", () => {
    const off = [{ at: new Date(), meta: { days: ["2026-12-22"], rest: false } }];
    const rest = restDaysFromEvents(off, tripDays(texas));
    expect(rest.has("2026-12-23")).toBe(true);
    expect(rest.has("2026-12-22")).toBe(false);
  });
});
