import { describe, expect, it } from "vitest";
import { driveMinutes, driveTable, matchPlace, travelNotes } from "@/lib/places-travel";
import type { SavedPlaceRecord } from "@/lib/places-sync";

const place = (id: string, name: string, latitude: number, longitude: number, address: string | null = null): SavedPlaceRecord => ({
  id,
  name,
  latitude,
  longitude,
  radius: 150,
  startsLabel: null,
  startsCategory: null,
  address,
  notes: null,
  watch: true,
});

// Roughly Fremont / Newark.
const home = place("h", "Home", 37.5485, -121.9886);
const stEdward = place("e", "St. Edward", 37.5297, -122.0375, "5788 Thornton Ave, Newark, CA");
const holySpirit = place("s", "Holy Spirit", 37.5555, -121.9956);
const sf = place("f", "SF office", 37.7897, -122.3972);
const places = [home, stEdward, holySpirit, sf];

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

describe("driveMinutes", () => {
  it("is 0 for the same spot and grows with distance, in 5-minute steps", () => {
    expect(driveMinutes(home, home)).toBe(0);
    const church = driveMinutes(home, stEdward);
    expect(church).toBeGreaterThanOrEqual(10);
    expect(church).toBeLessThanOrEqual(20);
    expect(church % 5).toBe(0);
    const city = driveMinutes(home, sf);
    expect(city).toBeGreaterThan(30);
    expect(city).toBeLessThan(70);
  });

  it("builds a table of every ordered pair", () => {
    expect(driveTable([home, stEdward])).toHaveLength(2);
  });
});

describe("matchPlace", () => {
  it("finds a place by name or street, ignoring St./Saint", () => {
    expect(matchPlace("Mass at Saint Edward", places)?.id).toBe("e");
    expect(matchPlace("5788 Thornton Ave", places)?.id).toBe("e");
    expect(matchPlace("Holy Spirit Church", places)?.id).toBe("s");
    expect(matchPlace("Groceries", places)).toBeNull();
    expect(matchPlace(null, places)).toBeNull();
  });
});

describe("travelNotes", () => {
  it("flags a block at another place with no time to drive there", () => {
    const notes = travelNotes(
      [
        { title: "Dash", startsAt: at(6, 15), endsAt: at(9) },
        { title: "Mass", startsAt: at(9), endsAt: at(10), location: "St. Edward" },
        { title: "Lunch", startsAt: at(10, 30), endsAt: at(11) },
      ],
      places,
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ from: "Home", to: "St. Edward", gapMinutes: 0 });
    expect(notes[0]?.line).toContain("Leave by");
  });

  it("is quiet when the gap covers the drive or nothing moves", () => {
    expect(
      travelNotes(
        [
          { title: "Dash", startsAt: at(6), endsAt: at(8, 15) },
          { title: "Mass at St. Edward", startsAt: at(9), endsAt: at(10) },
        ],
        places,
      ),
    ).toEqual([]);
    expect(travelNotes([{ title: "A", startsAt: at(6), endsAt: at(7) }, { title: "B", startsAt: at(7), endsAt: at(8) }], places)).toEqual([]);
    expect(travelNotes([{ title: "A", startsAt: at(6), endsAt: at(7), location: "St. Edward" }], [])).toEqual([]);
  });
});
