import { describe, expect, it } from "vitest";
import {
  deriveTrips,
  freshTrips,
  isMotionTripId,
  matchTripsToEvents,
  pendingTrips,
  placeAt,
  tripMatchesTitle,
  type MotionActivity,
  type MotionSegment,
} from "@/lib/motion-trips";

const day = "2026-12-08";
const at = (hhmm: string) => new Date(`${day}T${hhmm}:00-08:00`);
const seg = (activity: MotionActivity, from: string, to: string, confidence = 2): MotionSegment => ({
  activity,
  start: at(from),
  end: at(to),
  confidence,
});
const NOW = at("20:00");

describe("deriveTrips", () => {
  it("joins a drive across red lights and labels it", () => {
    const trips = deriveTrips(
      [seg("automotive", "08:10", "08:20"), seg("automotive", "08:23", "08:38")],
      NOW,
    );
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ kind: "drive", label: "Drive", category: "commute", minutes: 28 });
    expect(isMotionTripId(trips[0].id)).toBe(true);
  });

  it("splits drives with a long stop between them", () => {
    const trips = deriveTrips(
      [seg("automotive", "08:10", "08:25"), seg("automotive", "08:45", "09:00")],
      NOW,
    );
    expect(trips.map((trip) => trip.minutes)).toEqual([15, 15]);
  });

  it("ignores short hops and low-confidence runs", () => {
    expect(deriveTrips([seg("automotive", "08:10", "08:13")], NOW)).toEqual([]);
    expect(deriveTrips([seg("automotive", "08:10", "08:40", 0)], NOW)).toEqual([]);
  });

  it("guesses a standalone walk from home is Arlo's", () => {
    const trips = deriveTrips([seg("walking", "06:05", "06:20"), seg("walking", "06:22", "06:31")], NOW);
    expect(trips).toEqual([
      expect.objectContaining({ kind: "walk", label: "Walk Arlo", category: "Arlo", minutes: 26 }),
    ]);
  });

  it("drops the walk to and from the car", () => {
    const trips = deriveTrips(
      [seg("walking", "07:55", "08:07"), seg("automotive", "08:10", "08:38"), seg("walking", "08:40", "08:52")],
      NOW,
    );
    expect(trips.map((trip) => trip.kind)).toEqual(["drive"]);
  });

  it("calls a walk away from home just a walk", () => {
    const trips = deriveTrips([seg("walking", "12:05", "12:25")], NOW, [
      { place: "Office", kind: "arrive", occurredAt: at("08:40") },
    ]);
    expect(trips[0]).toMatchObject({ label: "Walk", category: "exercise" });
  });

  it("calls a mostly-running walk a run", () => {
    const trips = deriveTrips([seg("walking", "06:00", "06:04"), seg("running", "06:04", "06:34")], NOW);
    expect(trips[0]).toMatchObject({ kind: "walk", label: "Run", category: "exercise" });
  });

  it("names a drive by the place you arrived at", () => {
    const signals = [{ place: "Gym", kind: "arrive" as const, occurredAt: at("18:22") }];
    expect(deriveTrips([seg("automotive", "18:00", "18:20")], NOW, signals)[0].label).toBe("Drive to Gym");
    const home = [{ place: "Home", kind: "arrive" as const, occurredAt: at("18:21") }];
    expect(deriveTrips([seg("automotive", "18:00", "18:20")], NOW, home)[0].label).toBe("Drive home");
  });

  it("waits until a trip has settled", () => {
    expect(deriveTrips([seg("automotive", "19:40", "19:55")], NOW)).toEqual([]);
    expect(deriveTrips([seg("automotive", "19:30", "19:45")], NOW)).toHaveLength(1);
  });
});

describe("placeAt", () => {
  it("follows arrivals and leaves", () => {
    const signals = [
      { place: "Home", kind: "arrive" as const, occurredAt: at("06:00") },
      { place: "Home", kind: "leave" as const, occurredAt: at("08:05") },
      { place: "Office", kind: "arrive" as const, occurredAt: at("08:40") },
    ];
    expect(placeAt(signals, at("07:00"))).toBe("Home");
    expect(placeAt(signals, at("08:20"))).toBeNull();
    expect(placeAt(signals, at("12:00"))).toBe("Office");
  });
});

describe("matching trips to planned blocks", () => {
  it("knows what a commute or a dog walk looks like", () => {
    expect(tripMatchesTitle("drive", "Commute to Lucid")).toBe(true);
    expect(tripMatchesTitle("drive", "Dash")).toBe(false);
    expect(tripMatchesTitle("walk", "Walk Arlo")).toBe(true);
    expect(tripMatchesTitle("walk", "Arlo")).toBe(true);
    expect(tripMatchesTitle("walk", "Commute")).toBe(false);
  });

  it("pairs a block with the nearest matching trip within half an hour", () => {
    const trips = deriveTrips(
      [seg("automotive", "08:20", "08:50"), seg("walking", "06:10", "06:35")],
      NOW,
    );
    const events = [
      { id: "c1", title: "Commute", startsAt: at("08:00"), endsAt: at("08:27") },
      { id: "a1", title: "Arlo", startsAt: at("06:00"), endsAt: at("06:20") },
      { id: "w1", title: "Work", startsAt: at("09:00"), endsAt: at("12:00") },
      { id: "c2", title: "Commute home", startsAt: at("17:30"), endsAt: at("18:00") },
    ];
    const matched = matchTripsToEvents(trips, events);
    expect(matched.get("c1")?.kind).toBe("drive");
    expect(matched.get("a1")?.kind).toBe("walk");
    expect(matched.has("w1")).toBe(false);
    expect(matched.has("c2")).toBe(false);
  });
});

describe("pendingTrips", () => {
  const trips = deriveTrips([seg("automotive", "08:10", "08:38"), seg("walking", "06:05", "06:30")], NOW);
  const since = at("00:00");

  it("leaves out trips covered by tracked time or already answered", () => {
    const covered = pendingTrips({
      trips,
      entries: [{ startedAt: at("08:05"), endedAt: at("08:40") }],
      answeredIds: new Set(),
      now: NOW,
      since,
    });
    expect(covered.map((trip) => trip.kind)).toEqual(["walk"]);
    const answered = pendingTrips({
      trips,
      entries: [],
      answeredIds: new Set([trips[0].id]),
      now: NOW,
      since,
    });
    expect(answered).toHaveLength(1);
  });

  it("treats a running timer as covering up to now", () => {
    const out = pendingTrips({
      trips,
      entries: [{ startedAt: at("06:00"), endedAt: null }],
      answeredIds: new Set(),
      now: NOW,
      since,
    });
    expect(out).toEqual([]);
  });
});

describe("freshTrips", () => {
  it("treats a trip that grew between syncs as the same trip", () => {
    const first = deriveTrips([seg("automotive", "08:10", "08:30")], NOW);
    const second = deriveTrips([seg("automotive", "08:10", "08:38")], NOW);
    expect(first[0].id).not.toBe(second[0].id);
    expect(freshTrips(second, first)).toEqual([]);
  });
});
