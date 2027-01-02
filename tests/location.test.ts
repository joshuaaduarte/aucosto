import { describe, expect, it } from "vitest";
import {
  CURRENT_PLACE_MAX_AGE_HOURS,
  deriveCurrentPlace,
  sleptAtPlace,
  type LocationEventLike,
} from "@/lib/location";

const now = new Date("2026-07-12T18:00:00Z");

function event(
  kind: "arrive" | "leave",
  place: string,
  hoursAgo: number,
): LocationEventLike {
  return {
    kind,
    place,
    occurredAt: new Date(now.getTime() - hoursAgo * 3_600_000),
  };
}

describe("deriveCurrentPlace", () => {
  it("returns the place of a fresh arrive event", () => {
    const result = deriveCurrentPlace([event("arrive", "Gym", 1)], now);
    expect(result?.place).toBe("Gym");
    expect(result?.since.getTime()).toBe(now.getTime() - 3_600_000);
  });

  it("returns null when the latest event is a leave", () => {
    expect(
      deriveCurrentPlace(
        [event("leave", "Gym", 0.5), event("arrive", "Gym", 2)],
        now,
      ),
    ).toBeNull();
  });

  it("ignores stale arrivals (missed geofence exits)", () => {
    expect(
      deriveCurrentPlace(
        [event("arrive", "Office", CURRENT_PLACE_MAX_AGE_HOURS + 1)],
        now,
      ),
    ).toBeNull();
  });

  it("still counts an arrival just inside the freshness window", () => {
    expect(
      deriveCurrentPlace(
        [event("arrive", "Office", CURRENT_PLACE_MAX_AGE_HOURS - 1)],
        now,
      )?.place,
    ).toBe("Office");
  });

  it("returns null for empty history and future-dated events", () => {
    expect(deriveCurrentPlace([], now)).toBeNull();
    expect(deriveCurrentPlace([event("arrive", "Home", -1)], now)).toBeNull();
  });
});

describe("sleptAtPlace", () => {
  const at = (text: string) => new Date(text);
  const house = "Ana's Family Home";
  const signal = (kind: "arrive" | "leave", when: string, place = house) => ({ place, kind, occurredAt: at(when) });
  const back = at("2027-01-01T14:27:00");

  it("knows the house you woke up in, however often you step out", () => {
    expect(
      sleptAtPlace(house, [signal("arrive", "2026-12-31T14:37:00"), signal("leave", "2027-01-01T14:20:00"), signal("arrive", "2027-01-01T14:27:00")], back),
    ).toBe(true);
  });

  it("takes a first signal that leaves the place as having been there", () => {
    expect(sleptAtPlace(house, [signal("leave", "2027-01-01T14:20:00"), signal("arrive", "2027-01-01T14:27:00")], back)).toBe(true);
  });

  it("is false for the first arrival, and for a night somewhere else", () => {
    expect(sleptAtPlace(house, [signal("arrive", "2027-01-01T14:27:00")], back)).toBe(false);
    expect(
      sleptAtPlace("Office", [signal("arrive", "2026-12-31T18:00:00", "Home"), signal("leave", "2027-01-01T08:00:00", "Home"), signal("arrive", "2027-01-01T14:27:00", "Office")], back),
    ).toBe(false);
    expect(
      sleptAtPlace("Office", [signal("arrive", "2026-12-31T08:00:00", "Office"), signal("leave", "2026-12-31T17:00:00", "Office")], back),
    ).toBe(false);
  });
});
