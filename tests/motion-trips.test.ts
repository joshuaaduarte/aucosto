import { describe, expect, it } from "vitest";
import {
  broadEntriesOver,
  entryCovers,
  planCatchUp,
  timerIsForTrip,
  deriveTrips,
  freshTrips,
  isMotionTripId,
  matchTripsToEvents,
  motionSyncSummary,
  pendingTrips,
  placeAt,
  pickArrivalStart,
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
    expect(isMotionTripId(trips[0]!.id)).toBe(true);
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
    expect(deriveTrips([seg("automotive", "18:00", "18:20")], NOW, signals)[0]!.label).toBe("Drive to Gym");
    const home = [{ place: "Home", kind: "arrive" as const, occurredAt: at("18:21") }];
    expect(deriveTrips([seg("automotive", "18:00", "18:20")], NOW, home)[0]!.label).toBe("Drive home");
  });

  it("holds back the first leg of an outing that is still under way", () => {
    // Gas stop at 19:20, back on the road at 19:32 and still driving at 19:58.
    const legs = [seg("automotive", "19:00", "19:20"), seg("automotive", "19:32", "19:58")];
    expect(deriveTrips(legs, NOW)).toEqual([]);
    expect(deriveTrips(legs, at("20:30"))).toHaveLength(2);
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
      answeredIds: new Set([trips[0]!.id]),
      now: NOW,
      since,
    });
    expect(answered).toHaveLength(1);
  });

  it("lets a timer started for the trip cover it, but not a forgotten one", () => {
    const startedForWalk = pendingTrips({
      trips,
      entries: [{ startedAt: at("06:00"), endedAt: null, label: "Out", category: null }],
      answeredIds: new Set(),
      now: NOW,
      since,
    });
    // Started 5 minutes before the walk: it was the walk. The later drive still shows.
    expect(startedForWalk.map((trip) => trip.kind)).toEqual(["drive"]);
    const forgotten = pendingTrips({
      trips,
      entries: [{ startedAt: at("05:00"), endedAt: null, label: "Dash", category: "Dash" }],
      answeredIds: new Set(),
      now: NOW,
      since,
    });
    expect(forgotten).toHaveLength(2);
  });
});

describe("freshTrips", () => {
  it("treats a trip that grew between syncs as the same trip", () => {
    const first = deriveTrips([seg("automotive", "08:10", "08:30")], NOW);
    const second = deriveTrips([seg("automotive", "08:10", "08:38")], NOW);
    expect(first[0]!.id).not.toBe(second[0]!.id);
    expect(freshTrips(second, first)).toEqual([]);
  });
});

describe("planCatchUp", () => {
  const drive = deriveTrips([seg("automotive", "07:48", "08:16")], NOW)[0]!;
  const walk = deriveTrips([seg("walking", "07:05", "07:26")], NOW)[0]!;
  const timer = (label: string, from: string, category: string | null = null) => ({
    id: "t1",
    label,
    category,
    startedAt: at(from),
  });

  it("stops a forgotten timer when the drive began, then logs the drive", () => {
    const steps = planCatchUp({ trips: [drive], running: timer("Dash", "05:35", "Dash"), entries: [], now: NOW });
    expect(steps).toEqual([
      { type: "stop", entryId: "t1", label: "Dash", at: at("07:48"), reason: "left", trip: drive },
      { type: "log", trip: drive },
    ]);
  });

  it("stops a commute timer when the drive ended, and logs nothing", () => {
    const steps = planCatchUp({ trips: [drive], running: timer("Commute", "07:47"), entries: [], now: NOW });
    expect(steps).toEqual([
      { type: "stop", entryId: "t1", label: "Commute", at: at("08:16"), reason: "arrived", trip: drive },
    ]);
  });

  it("follows a commute timer through a stop for gas", () => {
    const legs = deriveTrips([seg("automotive", "07:48", "08:00"), seg("automotive", "08:10", "08:25")], NOW);
    const steps = planCatchUp({ trips: legs, running: timer("Drive to work", "07:48"), entries: [], now: NOW });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: "stop", at: at("08:25"), reason: "arrived" });
  });

  it("leaves a timer started partway through the drive alone", () => {
    const steps = planCatchUp({ trips: [drive], running: timer("Emails", "08:10"), entries: [], now: NOW });
    expect(steps).toEqual([{ type: "log", trip: drive }]);
  });

  it("never stops another timer for a walk, but ends an Arlo timer when the walk ended", () => {
    expect(planCatchUp({ trips: [walk], running: timer("Dash", "05:35"), entries: [], now: NOW })).toEqual([]);
    const steps = planCatchUp({ trips: [walk], running: timer("Walk Arlo", "07:04", "Arlo"), entries: [], now: NOW });
    expect(steps).toEqual([
      { type: "stop", entryId: "t1", label: "Walk Arlo", at: at("07:26"), reason: "arrived", trip: walk },
    ]);
  });

  it("does not log a drive that tracked time already covers", () => {
    const steps = planCatchUp({
      trips: [drive],
      running: null,
      entries: [{ startedAt: at("07:45"), endedAt: at("08:20") }],
      now: NOW,
    });
    expect(steps).toEqual([]);
  });

  it("stops the forgotten timer once across a whole day of drives", () => {
    const evening = deriveTrips([seg("automotive", "17:02", "17:31")], NOW)[0]!;
    const steps = planCatchUp({ trips: [evening, drive], running: timer("Dash", "05:35"), entries: [], now: NOW });
    expect(steps.map((step) => step.type)).toEqual(["stop", "log", "log"]);
    expect(steps[0]).toMatchObject({ at: at("07:48") });
  });
});

describe("timerIsForTrip", () => {
  const drive = deriveTrips([seg("automotive", "07:48", "08:16")], NOW)[0]!;
  it("goes by the name, or by starting right as the trip began", () => {
    expect(timerIsForTrip({ startedAt: at("06:00"), label: "Commute" }, drive)).toBe(true);
    expect(timerIsForTrip({ startedAt: at("07:45"), label: "Lucid" }, drive)).toBe(true);
    expect(timerIsForTrip({ startedAt: at("06:00"), label: "Dash" }, drive)).toBe(false);
    expect(timerIsForTrip({ startedAt: at("08:10"), label: "Emails" }, drive)).toBe(false);
    expect(timerIsForTrip({ startedAt: at("09:00"), label: "Commute" }, drive)).toBe(false);
  });
});

describe("what counts as covering a trip", () => {
  const walk = deriveTrips([seg("walking", "07:05", "07:26")], NOW)[0]!;
  const drive = deriveTrips([seg("automotive", "07:48", "08:16")], NOW)[0]!;

  it("counts entries named like the trip or about its size, not long ones running across it", () => {
    expect(entryCovers({ startedAt: at("07:00"), endedAt: at("07:30"), label: "Break" }, walk)).toBe(true);
    expect(entryCovers({ startedAt: at("05:00"), endedAt: at("09:00"), label: "Arlo and chores" }, walk)).toBe(true);
    expect(entryCovers({ startedAt: at("05:35"), endedAt: at("07:48"), label: "Dash" }, walk)).toBe(false);
  });

  it("still offers a walk a long finished entry ran across, and names what it would trim", () => {
    const dash = { startedAt: at("05:35"), endedAt: at("07:48"), label: "Dash", category: "Dash" };
    const out = pendingTrips({ trips: [walk], entries: [dash], answeredIds: new Set(), now: NOW, since: at("00:00") });
    expect(out).toHaveLength(1);
    expect(broadEntriesOver(walk, [dash], NOW)).toEqual([dash]);
  });

  it("leaves a drive across a finished entry for a tap", () => {
    const dash = { startedAt: at("05:35"), endedAt: at("09:00"), label: "Dash", category: "Dash" };
    expect(planCatchUp({ trips: [drive], running: null, entries: [dash], now: NOW })).toEqual([]);
    const out = pendingTrips({ trips: [drive], entries: [dash], answeredIds: new Set(), now: NOW, since: at("00:00") });
    expect(out).toHaveLength(1);
  });
});

describe("part 2: saved places", () => {
  const home = [{ place: "Home", kind: "arrive" as const, occurredAt: at("05:00") }];

  it("marks a walk from a saved Home as sure, and one from nowhere known as a guess", () => {
    const walk = [seg("walking", "07:05", "07:26")];
    expect(deriveTrips(walk, NOW, home)[0]).toMatchObject({ label: "Walk Arlo", sure: true });
    expect(deriveTrips(walk, NOW)[0]?.sure).toBeUndefined();
  });

  it("stops a forgotten timer at a sure walk, logs the walk and offers a resume", () => {
    const [trip] = deriveTrips([seg("walking", "07:05", "07:26")], NOW, home);
    const steps = planCatchUp({
      trips: [trip!],
      running: { id: "e1", label: "Dash", category: "Dash", startedAt: at("05:35") },
      entries: [],
      now: NOW,
    });
    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ type: "stop", entryId: "e1", reason: "left", at: at("07:05"), resumeAt: at("07:26") });
    expect(steps[1]).toMatchObject({ type: "log" });
  });

  it("leaves an unsure walk for a tap", () => {
    const [trip] = deriveTrips([seg("walking", "07:05", "07:26")], NOW);
    const steps = planCatchUp({
      trips: [trip!],
      running: { id: "e1", label: "Dash", category: "Dash", startedAt: at("05:35") },
      entries: [],
      now: NOW,
    });
    expect(steps).toEqual([]);
  });

  it("counts a drive as over as soon as a saved place reports the arrival", () => {
    const drive = [seg("automotive", "07:48", "08:16")];
    const now = at("08:18");
    expect(deriveTrips(drive, now)).toHaveLength(0);
    const trips = deriveTrips(drive, now, [{ place: "Office", kind: "arrive", occurredAt: at("08:17") }]);
    expect(trips[0]).toMatchObject({ label: "Drive to Office", sure: true });
  });

  const base = {
    place: "Office",
    arrivedAt: at("08:17"),
    now: at("08:18"),
    hasRunningTimer: false,
    leftSince: false,
    sleptHere: false,
    linkedEventIds: new Set<string>(),
    placeDefault: { label: "Work", category: "work" },
  };
  const events = [
    { id: "c", title: "Commute", startsAt: at("07:45"), endsAt: at("08:15") },
    { id: "s", title: "Spec sheets", startsAt: at("08:30"), endsAt: at("10:00") },
    { id: "l", title: "Lunch", startsAt: at("12:00"), endsAt: at("12:30") },
  ];

  it("starts the planned block that begins soon after arriving", () => {
    expect(pickArrivalStart({ ...base, events })).toMatchObject({ label: "Spec sheets", calendarEventId: "s", startsAt: at("08:17") });
  });

  it("falls back to the place's default, and skips blocks already logged", () => {
    expect(pickArrivalStart({ ...base, events, linkedEventIds: new Set(["s"]) })).toMatchObject({ label: "Work", calendarEventId: null });
    expect(pickArrivalStart({ ...base, events: [], placeDefault: null })).toBeNull();
  });

  it("starts nothing at Home, with a timer running, after leaving, or for an old arrival", () => {
    expect(pickArrivalStart({ ...base, events, place: "Home" })).toBeNull();
    expect(pickArrivalStart({ ...base, events, hasRunningTimer: true })).toBeNull();
    expect(pickArrivalStart({ ...base, events, leftSince: true })).toBeNull();
    expect(pickArrivalStart({ ...base, events, sleptHere: true })).toBeNull();
    expect(pickArrivalStart({ ...base, events, now: at("12:00") })).toBeNull();
  });
});

describe("motionSyncSummary", () => {
  it("counts confident driving and walking in the last 24 hours and the newest segment", () => {
    const summary = motionSyncSummary(
      [
        seg("automotive", "08:25", "08:50"),
        seg("automotive", "09:00", "09:10", 0), // low confidence: not counted
        seg("walking", "12:00", "12:12", 1),
        seg("stationary", "12:12", "19:40"),
      ],
      NOW,
    );
    expect(summary).toEqual({
      segments: 4,
      newestSegmentEnd: at("19:40").toISOString(),
      drivingMinutes24h: 25,
      walkingMinutes24h: 12,
    });
  });

  it("is empty for an empty sync and ignores motion older than a day", () => {
    expect(motionSyncSummary([], NOW)).toEqual({
      segments: 0,
      newestSegmentEnd: null,
      drivingMinutes24h: 0,
      walkingMinutes24h: 0,
    });
    const old: MotionSegment = {
      activity: "automotive",
      start: new Date(NOW.getTime() - 30 * 3600_000),
      end: new Date(NOW.getTime() - 29 * 3600_000),
      confidence: 2,
    };
    expect(motionSyncSummary([old], NOW).drivingMinutes24h).toBe(0);
  });
});
