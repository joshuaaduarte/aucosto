// Drives, walks and rides from the iPhone's motion history — pure rules.
//
// The iPhone keeps about a week of Core Motion activity (walking, driving,
// cycling…) whether or not any app is open. The app reads it on open and
// sends it as segments: runs of one activity, already collapsed on the
// phone. Everything that judges those segments lives here so it can be
// tested: which runs become a trip, what a trip is called, and when a trip
// is really the planned calendar block it overlaps ("Commute", "Walk Arlo").
//
// Trips are only ever guesses offered in "Did these happen?"; nothing is
// logged until a tap. No DB access — tested in tests/motion-trips.test.ts.
// Orchestration: src/lib/motion-confirmations.ts. Endpoint: /api/motion/app.

import { isHomePlace } from "@/lib/location-visits";
import type { LocationKind } from "@/lib/location";

export type MotionActivity = "automotive" | "cycling" | "running" | "walking" | "stationary" | "unknown";

export type MotionSegment = {
  activity: MotionActivity;
  start: Date;
  end: Date;
  /** Core Motion's confidence: 0 low, 1 medium, 2 high. */
  confidence: number;
};

export type TripKind = "drive" | "walk" | "ride";

export type MotionTrip = {
  /** Stable id: "motion:<kind>:<startMs>:<endMs>". */
  id: string;
  kind: TripKind;
  label: string;
  category: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
};

export type PlaceSignal = { place: string; kind: LocationKind; occurredAt: Date };

const MINUTE = 60_000;

type KindRule = {
  activities: MotionActivity[];
  /** Pauses this short don't break a trip (red lights, a sniff stop). */
  maxGapMinutes: number;
  minMinutes: number;
  maxMinutes: number;
};

const RULES: Record<TripKind, KindRule> = {
  drive: { activities: ["automotive"], maxGapMinutes: 6, minMinutes: 5, maxMinutes: 4 * 60 },
  walk: { activities: ["walking", "running"], maxGapMinutes: 3, minMinutes: 8, maxMinutes: 3 * 60 },
  ride: { activities: ["cycling"], maxGapMinutes: 4, minMinutes: 8, maxMinutes: 4 * 60 },
};

/** A walk this close to a drive is getting to or from the car, not a walk. */
const NEAR_DRIVE_MINUTES = 15;
/** A standalone walk this long, from home, is most likely Arlo's. */
const ARLO_MIN_MINUTES = 10;
const ARLO_MAX_MINUTES = 90;
/** An arrival this soon after a drive names where the drive went. */
const ARRIVAL_SLACK_MINUTES = 15;
/** Trips are only judged once they've been over this long (the end can still grow). */
export const SETTLE_MINUTES = 10;

const MOTION_PREFIX = "motion:";

export const MOTION_NOTE = "From iPhone motion (times est.)";

export function isMotionTripId(id: string): boolean {
  return id.startsWith(MOTION_PREFIX);
}

export function motionTripId(kind: TripKind, start: Date, end: Date): string {
  return `${MOTION_PREFIX}${kind}:${start.getTime()}:${end.getTime()}`;
}

function overlapMs(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

type Run = { start: number; end: number; runningMs: number; totalMs: number };

/** Merge the kind's confident segments into runs, bridging short pauses. */
function runsFor(segments: MotionSegment[], rule: KindRule): Run[] {
  const runs: Run[] = [];
  let current: Run | null = null;
  for (const segment of segments) {
    if (!rule.activities.includes(segment.activity) || segment.confidence < 1) continue;
    const start = segment.start.getTime();
    const end = segment.end.getTime();
    if (end <= start) continue;
    const length = end - start;
    const running = segment.activity === "running" ? length : 0;
    if (current && start - current.end <= rule.maxGapMinutes * MINUTE) {
      current.end = Math.max(current.end, end);
      current.runningMs += running;
      current.totalMs += length;
    } else {
      if (current) runs.push(current);
      current = { start, end, runningMs: running, totalMs: length };
    }
  }
  if (current) runs.push(current);
  return runs.filter((run) => {
    const minutes = (run.end - run.start) / MINUTE;
    return minutes >= rule.minMinutes && minutes <= rule.maxMinutes;
  });
}

/** The place you were at, at `at`: the latest arrival with no leave or later arrival since. */
export function placeAt(signals: PlaceSignal[], at: Date): string | null {
  let place: string | null = null;
  for (const signal of [...signals].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    if (signal.occurredAt > at) break;
    if (signal.kind === "arrive") place = signal.place;
    else if (place && signal.place.trim().toLowerCase() === place.trim().toLowerCase()) place = null;
  }
  return place;
}

function driveLabel(end: number, signals: PlaceSignal[]): string {
  const arrival = signals
    .filter(
      (signal) =>
        signal.kind === "arrive" &&
        signal.occurredAt.getTime() >= end - ARRIVAL_SLACK_MINUTES * MINUTE &&
        signal.occurredAt.getTime() <= end + ARRIVAL_SLACK_MINUTES * MINUTE,
    )
    .sort((a, b) => Math.abs(a.occurredAt.getTime() - end) - Math.abs(b.occurredAt.getTime() - end))[0];
  if (!arrival) return "Drive";
  return isHomePlace(arrival.place) ? "Drive home" : `Drive to ${arrival.place}`;
}

/**
 * Trips from the phone's motion segments. Drives win over anything they
 * overlap; a walk right before or after a drive is the walk to the car and
 * is left out; a standalone walk from home (or from somewhere unknown) is
 * guessed to be Arlo's. Only trips that ended `SETTLE_MINUTES` before `now`
 * are returned, so their ids stay stable between syncs.
 */
export function deriveTrips(
  segments: MotionSegment[],
  now: Date,
  signals: PlaceSignal[] = [],
): MotionTrip[] {
  const ordered = [...segments].sort((a, b) => a.start.getTime() - b.start.getTime());
  const settledBefore = now.getTime() - SETTLE_MINUTES * MINUTE;
  const drives = runsFor(ordered, RULES.drive);
  const trips: MotionTrip[] = [];

  const push = (kind: TripKind, run: Run, label: string, category: string) => {
    if (run.end > settledBefore) return;
    const startsAt = new Date(run.start);
    const endsAt = new Date(run.end);
    trips.push({
      id: motionTripId(kind, startsAt, endsAt),
      kind,
      label,
      category,
      startsAt,
      endsAt,
      minutes: Math.round((run.end - run.start) / MINUTE),
    });
  };

  for (const drive of drives) push("drive", drive, driveLabel(drive.end, signals), "commute");

  const nearDrive = (run: Run) =>
    drives.some(
      (drive) =>
        overlapMs(run.start, run.end, drive.start - NEAR_DRIVE_MINUTES * MINUTE, drive.end + NEAR_DRIVE_MINUTES * MINUTE) > 0,
    );
  const insideDrive = (run: Run) =>
    drives.some((drive) => overlapMs(run.start, run.end, drive.start, drive.end) > (run.end - run.start) / 2);

  for (const ride of runsFor(ordered, RULES.ride)) {
    if (insideDrive(ride)) continue;
    push("ride", ride, "Bike ride", "exercise");
  }

  for (const walk of runsFor(ordered, RULES.walk)) {
    if (insideDrive(walk)) continue;
    const minutes = (walk.end - walk.start) / MINUTE;
    if (walk.runningMs > walk.totalMs / 2) {
      push("walk", walk, "Run", "exercise");
      continue;
    }
    const place = placeAt(signals, new Date(walk.start));
    const fromHome = place === null || isHomePlace(place);
    const arlo = !nearDrive(walk) && fromHome && minutes >= ARLO_MIN_MINUTES && minutes <= ARLO_MAX_MINUTES;
    if (arlo) push("walk", walk, "Walk Arlo", "Arlo");
    else if (!nearDrive(walk)) push("walk", walk, "Walk", "exercise");
    // Near a drive: getting to or from the car. Not worth a prompt.
  }

  return trips.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/**
 * Whether a planned calendar block is the trip itself: a drive during
 * "Commute" / "Drive to …", a walk during "Walk Arlo". Then the block is what
 * gets logged, at the times the phone saw.
 */
export function tripMatchesTitle(kind: TripKind, title: string): boolean {
  const text = title.toLowerCase();
  if (kind === "drive") return /\b(commute|drive|driving|travel|car|head(ing)? (to|home|out)|to (the )?(office|work|home))\b/.test(text);
  if (kind === "walk") return /\b(walk|walking|arlo|dog|run|jog)\b/.test(text);
  return /\b(bike|ride|cycl)/.test(text);
}

/** Pairs a trip with the planned block it most likely is, within half an hour. */
export function matchTripsToEvents<E extends { id: string; title: string; startsAt: Date; endsAt: Date }>(
  trips: MotionTrip[],
  events: E[],
): Map<string, MotionTrip> {
  const slack = 30 * MINUTE;
  const byEvent = new Map<string, MotionTrip>();
  const used = new Set<string>();
  for (const event of events) {
    let best: { trip: MotionTrip; distance: number } | null = null;
    for (const trip of trips) {
      if (used.has(trip.id) || !tripMatchesTitle(trip.kind, event.title)) continue;
      const near = overlapMs(
        trip.startsAt.getTime(),
        trip.endsAt.getTime(),
        event.startsAt.getTime() - slack,
        event.endsAt.getTime() + slack,
      );
      if (near <= 0) continue;
      const distance = Math.abs(trip.startsAt.getTime() - event.startsAt.getTime());
      if (!best || distance < best.distance) best = { trip, distance };
    }
    if (best) {
      byEvent.set(event.id, best.trip);
      used.add(best.trip.id);
    }
  }
  return byEvent;
}

/**
 * Trips still worth asking about: ended since `since`, not answered, and not
 * already half covered by tracked time (a timer or a logged entry, including
 * what Claude logged from your messages).
 */
export function pendingTrips(input: {
  trips: MotionTrip[];
  entries: Array<{ startedAt: Date; endedAt: Date | null }>;
  answeredIds: Set<string>;
  now: Date;
  since: Date;
  limit?: number;
}): MotionTrip[] {
  const nowMs = input.now.getTime();
  const sinceMs = input.since.getTime();
  const out = input.trips.filter((trip) => {
    if (input.answeredIds.has(trip.id)) return false;
    const start = trip.startsAt.getTime();
    const end = trip.endsAt.getTime();
    if (end > nowMs || end < sinceMs) return false;
    let covered = 0;
    for (const entry of input.entries) {
      covered += overlapMs(start, end, entry.startedAt.getTime(), (entry.endedAt ?? input.now).getTime());
    }
    return covered < (end - start) / 2;
  });
  out.sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime());
  return input.limit ? out.slice(0, input.limit) : out;
}

/** A new trip overlapping one already recorded is the same trip, seen again. */
export function freshTrips(trips: MotionTrip[], known: MotionTrip[]): MotionTrip[] {
  return trips.filter(
    (trip) =>
      !known.some(
        (old) =>
          old.kind === trip.kind &&
          overlapMs(old.startsAt.getTime(), old.endsAt.getTime(), trip.startsAt.getTime(), trip.endsAt.getTime()) > 0,
      ),
  );
}

// ── "Forgot to stop the timer?" ─────────────────────────────────────────────

export type RunningTimer = { id: string; label: string; category: string | null; startedAt: Date };

export type TimerStopSuggestion = {
  /** "timerstop:<entryId>:<tripId>" — answered once, per timer and trip. */
  id: string;
  entryId: string;
  tripId: string;
  stopAt: Date;
  /** "left": a different activity began (stop when it started). "arrived": the timer was this trip (stop when it ended). */
  reason: "left" | "arrived";
  trip: MotionTrip;
};

const TIMER_STOP_PREFIX = "timerstop:";
/** A trip this soon after starting the timer is probably how you got there. */
const TIMER_GRACE_MINUTES = 10;

export function isTimerStopId(id: string): boolean {
  return id.startsWith(TIMER_STOP_PREFIX);
}

export function parseTimerStopId(id: string): { entryId: string; tripId: string } | null {
  if (!isTimerStopId(id)) return null;
  const rest = id.slice(TIMER_STOP_PREFIX.length);
  const split = rest.indexOf(":");
  if (split <= 0) return null;
  return { entryId: rest.slice(0, split), tripId: rest.slice(split + 1) };
}

/**
 * A running timer the phone says you've moved on from. When the timer is the
 * trip itself (a "Commute" timer, an "Arlo" timer) and the trip ended, stop
 * it at the end: you got there. Otherwise, when you started driving or
 * walking well after the timer started, stop it when you left. Answered
 * suggestions (`dismissedIds`) don't come back.
 */
export function timerStopSuggestion(input: {
  running: RunningTimer | null;
  trips: MotionTrip[];
  dismissedIds: Set<string>;
  now: Date;
}): TimerStopSuggestion | null {
  const { running } = input;
  if (!running) return null;
  const startMs = running.startedAt.getTime();
  const settled = input.now.getTime() - SETTLE_MINUTES * MINUTE;
  const text = `${running.label} ${running.category ?? ""}`;
  const make = (trip: MotionTrip, reason: TimerStopSuggestion["reason"]): TimerStopSuggestion | null => {
    const id = `${TIMER_STOP_PREFIX}${running.id}:${trip.id}`;
    if (input.dismissedIds.has(id)) return null;
    return {
      id,
      entryId: running.id,
      tripId: trip.id,
      stopAt: reason === "arrived" ? trip.endsAt : trip.startsAt,
      reason,
      trip,
    };
  };

  const ordered = [...input.trips].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  // The timer is the trip: the latest matching trip that ended after it started.
  const same = ordered
    .filter((trip) => tripMatchesTitle(trip.kind, text))
    .filter((trip) => trip.endsAt.getTime() > startMs && trip.endsAt.getTime() <= settled);
  for (const trip of same.reverse()) {
    const suggestion = make(trip, "arrived");
    if (suggestion) return suggestion;
  }
  if (same.length > 0) return null;

  // Something else began: the first other trip well after the timer started.
  for (const trip of ordered) {
    if (tripMatchesTitle(trip.kind, text)) continue;
    if (trip.startsAt.getTime() < startMs + TIMER_GRACE_MINUTES * MINUTE) continue;
    const suggestion = make(trip, "left");
    if (suggestion) return suggestion;
  }
  return null;
}
