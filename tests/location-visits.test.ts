import { describe, expect, it } from "vitest";
import {
  deriveVisits,
  guessPlaceCategory,
  isHomePlace,
  isVisitId,
  pendingVisits,
  type VisitSignal,
} from "@/lib/location-visits";

const at = (time: string) => new Date(`2026-11-29T${time}:00`);
const sig = (place: string, kind: "arrive" | "leave", time: string): VisitSignal => ({
  place,
  kind,
  occurredAt: at(time),
});

describe("deriveVisits", () => {
  it("pairs an arrival with the next leave at the same place", () => {
    const visits = deriveVisits([sig("Gym", "arrive", "18:12"), sig("Gym", "leave", "19:05")]);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ place: "Gym", minutes: 53 });
    expect(isVisitId(visits[0]!.id)).toBe(true);
  });

  it("accepts signals in any order and ignores case in place names", () => {
    const visits = deriveVisits([sig("gym", "leave", "19:05"), sig("Gym", "arrive", "18:12")]);
    expect(visits).toHaveLength(1);
  });

  it("closes a visit at the next arrival elsewhere when the exit was missed", () => {
    const visits = deriveVisits([
      sig("Office", "arrive", "08:40"),
      sig("Gym", "arrive", "17:40"),
      sig("Gym", "leave", "18:30"),
    ]);
    expect(visits.map((visit) => [visit.place, visit.minutes])).toEqual([
      ["Office", 540],
      ["Gym", 50],
    ]);
  });

  it("keeps the first arrival when the geofence fires twice", () => {
    const visits = deriveVisits([
      sig("Gym", "arrive", "18:00"),
      sig("Gym", "arrive", "18:20"),
      sig("Gym", "leave", "19:00"),
    ]);
    expect(visits[0]!.minutes).toBe(60);
  });

  it("drops drive-bys, missed exits and visits still open", () => {
    expect(deriveVisits([sig("Store", "arrive", "12:00"), sig("Store", "leave", "12:08")])).toEqual([]);
    expect(
      deriveVisits([
        { place: "Office", kind: "arrive", occurredAt: new Date("2026-11-27T08:00:00") },
        { place: "Office", kind: "leave", occurredAt: new Date("2026-11-29T08:00:00") },
      ]),
    ).toEqual([]);
    expect(deriveVisits([sig("Gym", "arrive", "18:00")])).toEqual([]);
    expect(deriveVisits([sig("Gym", "leave", "18:00")])).toEqual([]);
  });
});

describe("pendingVisits", () => {
  const visits = deriveVisits([
    sig("Home", "arrive", "06:00"),
    sig("Home", "leave", "08:10"),
    sig("Office", "arrive", "08:40"),
    sig("Office", "leave", "17:15"),
    sig("Gym", "arrive", "17:40"),
    sig("Gym", "leave", "18:30"),
  ]);
  const base = {
    visits,
    entries: [],
    answeredIds: new Set<string>(),
    now: new Date("2026-11-30T07:00:00"),
    since: new Date("2026-11-29T00:00:00"),
  };

  it("leaves out home and lists the newest first", () => {
    expect(pendingVisits(base).map((visit) => visit.place)).toEqual(["Gym", "Office"]);
  });

  it("leaves out visits already answered or mostly tracked", () => {
    const gym = visits.find((visit) => visit.place === "Gym")!;
    expect(pendingVisits({ ...base, answeredIds: new Set([gym.id]) }).map((v) => v.place)).toEqual(["Office"]);
    expect(
      pendingVisits({
        ...base,
        entries: [{ startedAt: at("09:00"), endedAt: at("16:00") }],
      }).map((v) => v.place),
    ).toEqual(["Gym"]);
  });

  it("leaves out visits that have not ended or are older than the window", () => {
    expect(pendingVisits({ ...base, now: at("18:00") }).map((v) => v.place)).toEqual(["Office"]);
    expect(pendingVisits({ ...base, since: new Date("2026-11-30T00:00:00") })).toEqual([]);
  });
});

describe("place names", () => {
  it("recognises home", () => {
    expect(isHomePlace("Home")).toBe(true);
    expect(isHomePlace(" my house ")).toBe(true);
    expect(isHomePlace("Home Depot")).toBe(false);
  });

  it("guesses a category only when the name says something", () => {
    expect(guessPlaceCategory("Gym")).toBe("exercise");
    expect(guessPlaceCategory("Lucid Office")).toBe("work");
    expect(guessPlaceCategory("Car")).toBe("commute");
    expect(guessPlaceCategory("Costco")).toBe("errands");
    expect(guessPlaceCategory("Troy's place")).toBeNull();
  });
});
