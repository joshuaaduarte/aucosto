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
  /**
   * Sure enough to act on without a tap. Drives always are; a walk is when
   * it left a saved Home and fits Arlo's usual length.
   */
  sure?: boolean;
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
/** Same-kind trips this close together are legs of one outing (a stop for gas). */
const CHAIN_MINUTES = 20;

const MOTION_PREFIX = "motion:";

export const MOTION_NOTE = "(est.) from iPhone";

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
  /** Away on a trip that day: Arlo is boarded, so a walk is just a walk. */
  away: (at: Date) => boolean = () => false,
): MotionTrip[] {
  const ordered = [...segments].sort((a, b) => a.start.getTime() - b.start.getTime());
  const settledBefore = now.getTime() - SETTLE_MINUTES * MINUTE;
  const drives = runsFor(ordered, RULES.drive);
  const trips: MotionTrip[] = [];
  // Still moving: confident motion of a kind that hasn't settled yet. A trip
  // followed closely by it is an earlier leg of an outing still under way,
  // and waits for the next sync so the whole outing is judged at once.
  const unsettledStarts: Record<TripKind, number[]> = { drive: [], walk: [], ride: [] };
  for (const segment of ordered) {
    if (segment.confidence < 1 || segment.end.getTime() <= settledBefore) continue;
    for (const kind of Object.keys(RULES) as TripKind[]) {
      if (RULES[kind].activities.includes(segment.activity)) unsettledStarts[kind].push(segment.start.getTime());
    }
  }

  // An arrival at a saved place right after a drive means the drive is over:
  // no need to wait out the settle time.
  const arrivedAfter = (end: number) =>
    signals.some(
      (signal) =>
        signal.kind === "arrive" &&
        signal.occurredAt.getTime() >= end - 2 * MINUTE &&
        signal.occurredAt.getTime() <= Math.min(end + ARRIVAL_SLACK_MINUTES * MINUTE, now.getTime()),
    );

  const push = (kind: TripKind, run: Run, label: string, category: string, sure = kind === "drive") => {
    if (run.end > settledBefore && !(kind === "drive" && arrivedAfter(run.end))) return;
    if (unsettledStarts[kind].some((start) => start > run.end && start - run.end <= CHAIN_MINUTES * MINUTE)) return;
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
      ...(sure ? { sure: true } : {}),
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
      // The phone knows running when it sees it: nothing to confirm.
      push("walk", walk, "Run", "exercise", true);
      continue;
    }
    const place = placeAt(signals, new Date(walk.start));
    const fromHome = place === null || isHomePlace(place);
    const arlo = !away(new Date(walk.start)) && !nearDrive(walk) && fromHome && minutes >= ARLO_MIN_MINUTES && minutes <= ARLO_MAX_MINUTES;
    // From a saved Home it's sure; from nowhere known it's only a guess.
    if (arlo) push("walk", walk, "Walk Arlo", "Arlo", place !== null);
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

export type CoverEntry = {
  startedAt: Date;
  endedAt: Date | null;
  label?: string | null;
  category?: string | null;
};

/** A finished entry this many times longer than the trip is about something else. */
const BROAD_FACTOR = 3;

/**
 * Whether an entry accounts for a trip, rather than merely running across
 * it. A running timer does when it is the trip (`timerIsForTrip`). A
 * finished entry does when it is named like the trip or is about its size;
 * a two-hour "Dash" across a 20-minute dog walk is a timer that was
 * forgotten or interrupted, and doesn't hide the walk.
 */
export function entryCovers(entry: CoverEntry, trip: MotionTrip): boolean {
  if (!entry.endedAt) return timerIsForTrip(entry, trip);
  if (tripMatchesTitle(trip.kind, `${entry.label ?? ""} ${entry.category ?? ""}`)) return true;
  const length = entry.endedAt.getTime() - entry.startedAt.getTime();
  return length <= BROAD_FACTOR * (trip.endsAt.getTime() - trip.startsAt.getTime());
}

/** Milliseconds of the trip that entries about it already cover. */
export function coveredMs(trip: MotionTrip, entries: CoverEntry[], now: Date): number {
  const start = trip.startsAt.getTime();
  const end = trip.endsAt.getTime();
  let covered = 0;
  for (const entry of entries) {
    if (!entryCovers(entry, trip)) continue;
    covered += overlapMs(start, end, entry.startedAt.getTime(), (entry.endedAt ?? now).getTime());
  }
  return covered;
}

/**
 * Entries that run across a trip without being about it: logging the trip
 * takes its minutes out of these (see `carveWindows`).
 */
export function broadEntriesOver<E extends CoverEntry>(trip: MotionTrip, entries: E[], now: Date): E[] {
  const start = trip.startsAt.getTime();
  const end = trip.endsAt.getTime();
  return entries.filter(
    (entry) =>
      !entryCovers(entry, trip) &&
      entry.startedAt.getTime() < start &&
      overlapMs(start, end, entry.startedAt.getTime(), (entry.endedAt ?? now).getTime()) > 0,
  );
}

/**
 * Trips still worth asking about: ended since `since`, not answered, and not
 * already half covered by tracked time that is about them (`entryCovers`),
 * including what Claude logged from your messages.
 */
export function pendingTrips(input: {
  trips: MotionTrip[];
  entries: CoverEntry[];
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
    const covered = coveredMs(trip, input.entries, input.now);
    return covered < (end - start) / 2;
  });
  out.sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime());
  return input.limit ? out.slice(0, input.limit) : out;
}

/** A timer started this long before a trip, or just after it began, was started for it. */
const TIMER_GRACE_MINUTES = 10;
const TIMER_LATE_MINUTES = 2;

/**
 * Whether a running timer is this trip: named like it and started before it
 * ended, or started right as it began whatever it's called.
 */
export function timerIsForTrip(
  timer: { startedAt: Date; label?: string | null; category?: string | null },
  trip: MotionTrip,
): boolean {
  const started = timer.startedAt.getTime();
  if (started >= trip.endsAt.getTime()) return false;
  if (tripMatchesTitle(trip.kind, `${timer.label ?? ""} ${timer.category ?? ""}`)) return true;
  const tripStart = trip.startsAt.getTime();
  return started >= tripStart - TIMER_GRACE_MINUTES * MINUTE && started <= tripStart + TIMER_LATE_MINUTES * MINUTE;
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

// ── Catch-up: what the phone's record changes by itself ─────────────────────

export type RunningTimer = { id: string; label: string; category: string | null; startedAt: Date };

export type CatchUpStep =
  | {
      type: "stop";
      entryId: string;
      label: string;
      at: Date;
      /** "left": you drove off with it running. "arrived": the timer was the trip, and the trip ended. */
      reason: "left" | "arrived";
      trip: MotionTrip;
      /** A walk interrupted it: offer to resume it from when the walk ended. */
      resumeAt?: Date;
    }
  | { type: "log"; trip: MotionTrip };

/**
 * What to change, without a tap, for trips seen for the first time (oldest
 * first). Only a timer that is still running is ever stopped, and only at a
 * minute the phone recorded:
 *
 * - a timer that is the trip itself ("Commute" during a drive, "Arlo" during
 *   a walk) stops when the trip, or the last leg of it, ended;
 * - any other timer still running when a drive, a run or a sure Arlo walk began
 *   stops at the minute it began (a walk also offers to resume the timer);
 * - a drive, run or sure walk that tracked time doesn't already account for is
 *   logged, unless a finished entry runs across it (finished entries only
 *   change by a tap).
 *
 * Other walks and rides are left for "Did these happen?".
 */
export function planCatchUp(input: {
  trips: MotionTrip[];
  running: RunningTimer | null;
  /** Finished entries around the trips (the running timer is passed separately). */
  entries: CoverEntry[];
  now: Date;
}): CatchUpStep[] {
  const steps: CatchUpStep[] = [];
  const trips = [...input.trips].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  let running = input.running;
  // Trips the running timer covered while it ran: nothing to log for them.
  const timed = new Set<string>();

  for (const [index, trip] of trips.entries()) {
    if (running && running.startedAt.getTime() < trip.endsAt.getTime()) {
      if (timerIsForTrip(running, trip)) {
        // Follow the outing through its later legs, then stop at the last end.
        let last = trip;
        timed.add(trip.id);
        for (const next of trips.slice(index + 1)) {
          if (next.kind !== trip.kind) continue;
          if (next.startsAt.getTime() - last.endsAt.getTime() > CHAIN_MINUTES * MINUTE) break;
          last = next;
          timed.add(next.id);
        }
        steps.push({ type: "stop", entryId: running.id, label: running.label, at: last.endsAt, reason: "arrived", trip: last });
        running = null;
        continue;
      }
      // Running since well before the drive: forgotten. One started partway
      // through the drive is something else, and is left alone.
      const auto = trip.kind === "drive" || trip.sure === true;
      if (auto && running.startedAt.getTime() < trip.startsAt.getTime()) {
        steps.push({
          type: "stop",
          entryId: running.id,
          label: running.label,
          at: trip.startsAt,
          reason: "left",
          trip,
          // You come back from a walk to what you were doing; not from a drive.
          ...(trip.kind === "walk" ? { resumeAt: trip.endsAt } : {}),
        });
        running = null;
      }
    }
    if (!(trip.kind === "drive" || trip.sure === true) || timed.has(trip.id)) continue;
    const length = trip.endsAt.getTime() - trip.startsAt.getTime();
    const finished = input.entries.filter((entry) => entry.endedAt);
    if (coveredMs(trip, finished, input.now) >= length / 2) continue;
    // A finished entry running across the drive ("Dash" until 9:00) is only
    // changed by a tap: the drive waits in "Did these happen?" instead.
    if (broadEntriesOver(trip, finished, input.now).length > 0) continue;
    steps.push({ type: "log", trip });
  }
  return steps;
}

// ── Saved places: what an arrival starts ────────────────────────────────────

/** A planned block starting this soon after you arrive is what you came for. */
const ARRIVAL_PLAN_MINUTES = 20;
/** An arrival older than this is history, not something to start a timer for. */
const ARRIVAL_STALE_MINUTES = 3 * 60;

export type ArrivalStart = {
  label: string;
  category: string | null;
  calendarEventId: string | null;
  startsAt: Date;
};

/**
 * What arriving at a saved place starts, if anything. Nothing while a timer
 * runs, at Home or where you slept last night (`sleptHere`: a family house, a
 * hotel), after you've left again, or for an old arrival. Otherwise
 * the planned block under way or starting within 20 minutes (not one that is
 * itself a trip, or already has time logged against it), else the place's
 * own default ("Work" at the office).
 */
export function pickArrivalStart<E extends { id: string; title: string; startsAt: Date; endsAt: Date; category?: string | null }>(input: {
  place: string;
  arrivedAt: Date;
  now: Date;
  hasRunningTimer: boolean;
  leftSince: boolean;
  sleptHere: boolean;
  events: E[];
  linkedEventIds: Set<string>;
  placeDefault: { label: string; category: string | null } | null;
}): ArrivalStart | null {
  const at = input.arrivedAt.getTime();
  if (input.hasRunningTimer || input.leftSince || input.sleptHere || isHomePlace(input.place)) return null;
  if (at > input.now.getTime() || input.now.getTime() - at > ARRIVAL_STALE_MINUTES * MINUTE) return null;
  const block = input.events
    .filter(
      (event) =>
        !input.linkedEventIds.has(event.id) &&
        !(["drive", "walk", "ride"] as TripKind[]).some((kind) => tripMatchesTitle(kind, event.title)) &&
        event.endsAt.getTime() > at &&
        event.startsAt.getTime() <= at + ARRIVAL_PLAN_MINUTES * MINUTE,
    )
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  if (block) {
    return { label: block.title, category: block.category ?? null, calendarEventId: block.id, startsAt: input.arrivedAt };
  }
  if (!input.placeDefault) return null;
  return { ...input.placeDefault, calendarEventId: null, startsAt: input.arrivedAt };
}

// ── What a sync contained, kept so "did the phone see it?" has an answer ────
// Raw segments are never stored. A sync leaves these few numbers on a
// `location.motion_checked` event: with them an agent can tell "the phone has
// not synced", "it synced but reported no driving" and "it reported driving
// that the rules did not turn into a trip" apart.

export type MotionSyncSummary = {
  /** Segments the phone sent. */
  segments: number;
  /** End of the newest segment: how fresh the phone's motion history was. */
  newestSegmentEnd: string | null;
  /** Minutes of each kind in the 24 hours before the sync (medium or high confidence). */
  drivingMinutes24h: number;
  walkingMinutes24h: number;
};

export function motionSyncSummary(segments: MotionSegment[], now: Date): MotionSyncSummary {
  const since = now.getTime() - 24 * 60 * MINUTE;
  let newest = 0;
  let driving = 0;
  let walking = 0;
  for (const segment of segments) {
    const start = segment.start.getTime();
    const end = Math.min(segment.end.getTime(), now.getTime());
    if (segment.end.getTime() > newest) newest = segment.end.getTime();
    if (segment.confidence < 1) continue;
    const overlap = end - Math.max(start, since);
    if (overlap <= 0) continue;
    if (segment.activity === "automotive") driving += overlap;
    else if (segment.activity === "walking" || segment.activity === "running") walking += overlap;
  }
  return {
    segments: segments.length,
    newestSegmentEnd: newest > 0 ? new Date(newest).toISOString() : null,
    drivingMinutes24h: Math.round(driving / MINUTE),
    walkingMinutes24h: Math.round(walking / MINUTE),
  };
}
