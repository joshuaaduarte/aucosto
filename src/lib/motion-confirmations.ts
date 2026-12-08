// Drives, walks and rides from the iPhone's motion history → one-tap time
// entries. Sits beside health-confirmations.ts and visit-confirmations.ts and
// feeds the same "Did these happen?" card. Composes the events, location and
// time services only (no prisma here). Pure rules: src/lib/motion-trips.ts.
//
// Trips aren't stored in a table of their own: each sync that finds new ones
// records one `location.motion_synced` event listing them, and the card reads
// them back from the event log. Raw motion segments are never stored.

import "server-only";
import {
  deriveTrips,
  freshTrips,
  MOTION_NOTE,
  pendingTrips,
  type MotionSegment,
  type MotionTrip,
  type TripKind,
} from "@/lib/motion-trips";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listLocationSignalsBetween } from "@/lib/services/location";
import { createPastEntry, listEntriesBetween } from "@/lib/services/time";

export const MOTION_SYNCED_EVENT = "location.motion_synced";
export const MOTION_TRIP_LOGGED_EVENT = "location.trip_logged";
export const MOTION_TRIP_SKIPPED_EVENT = "location.trip_skipped";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the app sends motion, and how long trips stay on offer. */
const LOOKBACK_MS = 3 * DAY_MS;

type StoredTrip = { id: string; kind: TripKind; label: string; category: string; start: string; end: string };

function toStored(trip: MotionTrip): StoredTrip {
  return {
    id: trip.id,
    kind: trip.kind,
    label: trip.label,
    category: trip.category,
    start: trip.startsAt.toISOString(),
    end: trip.endsAt.toISOString(),
  };
}

function fromStored(value: unknown): MotionTrip | null {
  if (!value || typeof value !== "object") return null;
  const trip = value as Partial<StoredTrip>;
  if (!trip.id || !trip.label || !trip.start || !trip.end) return null;
  const startsAt = new Date(trip.start);
  const endsAt = new Date(trip.end);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return null;
  const kind: TripKind = trip.kind === "walk" || trip.kind === "ride" ? trip.kind : "drive";
  return {
    id: trip.id,
    kind,
    label: trip.label,
    category: trip.category ?? "commute",
    startsAt,
    endsAt,
    minutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60000),
  };
}

/** Every trip recorded by syncs since `since`, deduped by id. */
async function storedTripsSince(userId: string, since: Date): Promise<MotionTrip[]> {
  const events = await listEventsOfTypeSince(userId, MOTION_SYNCED_EVENT, since);
  const byId = new Map<string, MotionTrip>();
  for (const event of events) {
    const meta = event.meta as { trips?: unknown[] } | null;
    for (const raw of meta?.trips ?? []) {
      const trip = fromStored(raw);
      if (trip) byId.set(trip.id, trip);
    }
  }
  return [...byId.values()];
}

export type MotionSyncResult = { trips: number; newTrips: number };

/** Apply one sync from the app. Safe to repeat: a trip already recorded is skipped. */
export async function applyAppMotionSync(
  userId: string,
  segments: MotionSegment[],
  now: Date = new Date(),
): Promise<MotionSyncResult> {
  const recentMs = now.getTime() - LOOKBACK_MS;
  const signals = await listLocationSignalsBetween(userId, {
    from: new Date(recentMs - DAY_MS),
    to: now,
  }).catch(() => []);
  const trips = deriveTrips(segments, now, signals).filter((trip) => trip.endsAt.getTime() >= recentMs);
  const known = await storedTripsSince(userId, new Date(recentMs - DAY_MS));
  const fresh = freshTrips(trips, known);
  if (fresh.length > 0) {
    await recordEvent({
      userId,
      tool: "location",
      type: MOTION_SYNCED_EVENT,
      meta: { trips: fresh.slice(0, 60).map(toStored) },
    });
  }
  return { trips: trips.length, newTrips: fresh.length };
}

function startOfYesterday(now: Date) {
  const day = new Date(now);
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Ended, unanswered, untracked trips since the start of yesterday. Never throws. */
export async function loadPendingTrips(
  userId: string,
  now: Date = new Date(),
  options: { limit?: number } = {},
): Promise<MotionTrip[]> {
  const since = startOfYesterday(now);
  try {
    const trips = await storedTripsSince(userId, new Date(since.getTime() - LOOKBACK_MS));
    if (trips.length === 0) return [];
    const [entries, logged, skipped] = await Promise.all([
      listEntriesBetween(userId, { from: since, to: now }),
      listEventsOfTypeSince(userId, MOTION_TRIP_LOGGED_EVENT, since),
      listEventsOfTypeSince(userId, MOTION_TRIP_SKIPPED_EVENT, since),
    ]);
    const answeredIds = new Set(
      [...logged, ...skipped].map((event) => event.refId).filter((id): id is string => Boolean(id)),
    );
    return pendingTrips({ trips, entries, answeredIds, now, since, limit: options.limit });
  } catch (error) {
    console.error("[motion] load failed", error);
    return [];
  }
}

/** Log one trip as a time entry. The id must match a recorded trip. */
export async function confirmMotionTrip(
  userId: string,
  tripId: string,
  now: Date = new Date(),
): Promise<{ entryId: string; title: string }> {
  const trip = (await storedTripsSince(userId, new Date(now.getTime() - 2 * LOOKBACK_MS))).find(
    (candidate) => candidate.id === tripId,
  );
  if (!trip) throw new Error("That trip isn't in your recent phone history any more.");
  const entry = await createPastEntry(userId, {
    label: trip.label,
    category: trip.category,
    notes: MOTION_NOTE,
    startedAt: trip.startsAt,
    endedAt: trip.endsAt,
  });
  await recordEvent({
    userId,
    tool: "location",
    type: MOTION_TRIP_LOGGED_EVENT,
    refId: trip.id,
    meta: { label: trip.label, entryId: entry.id },
  });
  return { entryId: entry.id, title: trip.label };
}

/** "Skip" — remembered so the trip doesn't come back. */
export async function skipMotionTrip(userId: string, tripId: string): Promise<void> {
  await recordEvent({ userId, tool: "location", type: MOTION_TRIP_SKIPPED_EVENT, refId: tripId });
}
