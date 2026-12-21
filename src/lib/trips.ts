// Trips: dates away, and what the rest of the app does with them. While a
// trip is on, its days count as rest days (streaks and habits pause), the
// usual-day draft stays out of the way, work tasks wait unless they're due,
// and household chores don't push. Pure; tested in tests/trips.test.ts.
//
// Event log only, no table: every save is one "trip.saved" event carrying the
// trip's whole state (refId = trip id, newest wins); "trip.removed" drops it.

import { isNamedZone } from "@/lib/server-zone";

export const TRIP_SAVED_EVENT = "trip.saved";
export const TRIP_REMOVED_EVENT = "trip.removed";
/** Longest trip we accept: past this it's a move, not a trip. */
export const TRIP_MAX_DAYS = 90;
/** Today shows a trip this many days before it starts. */
export const TRIP_SOON_DAYS = 14;

export type Trip = {
  id: string;
  name: string;
  /** "YYYY-MM-DD", both days included. */
  startOn: string;
  endOn: string;
  /** Clock at the destination, when it isn't home's. */
  zone: string | null;
  budgetCents: number | null;
  /** The Home list holding what to pack. */
  packingListId: string | null;
};

export const TRIP_ZONES = [
  { value: "America/Los_Angeles", label: "Pacific" },
  { value: "America/Denver", label: "Mountain" },
  { value: "America/Chicago", label: "Central" },
  { value: "America/New_York", label: "Eastern" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
] as const;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function utc(key: string): number {
  return Date.parse(`${key}T00:00:00Z`);
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_KEY.test(value)) return false;
  const at = utc(value);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/** Whole days from key `a` to key `b`. */
export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** Every day of the trip, both ends included. */
export function tripDays(trip: Pick<Trip, "startOn" | "endOn">): string[] {
  const count = Math.min(daysBetween(trip.startOn, trip.endOn), TRIP_MAX_DAYS);
  return Array.from({ length: count + 1 }, (_, i) =>
    new Date(utc(trip.startOn) + i * 86_400_000).toISOString().slice(0, 10),
  );
}

/** What's wrong with these dates, in words, or null. */
export function tripDatesProblem(startOn: string, endOn: string): string | null {
  if (!isDateKey(startOn) || !isDateKey(endOn)) return "Pick both dates.";
  const length = daysBetween(startOn, endOn);
  if (length < 0) return "The trip ends before it starts.";
  if (length > TRIP_MAX_DAYS) return `Trips can be up to ${TRIP_MAX_DAYS} days.`;
  return null;
}

function tripFrom(refId: string | null, meta: unknown): Trip | null {
  if (!refId || !meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  if (typeof m.name !== "string" || !isDateKey(m.startOn) || !isDateKey(m.endOn)) return null;
  if (tripDatesProblem(m.startOn, m.endOn)) return null;
  return {
    id: refId,
    name: m.name,
    startOn: m.startOn,
    endOn: m.endOn,
    zone: isNamedZone(m.zone) ? m.zone : null,
    budgetCents: typeof m.budgetCents === "number" && m.budgetCents > 0 ? Math.round(m.budgetCents) : null,
    packingListId: typeof m.packingListId === "string" ? m.packingListId : null,
  };
}

/** Current trips, soonest first, from events in the order they happened. */
export function tripsFromEvents(events: ReadonlyArray<{ type: string; refId: string | null; meta: unknown }>): Trip[] {
  const byId = new Map<string, Trip>();
  for (const event of events) {
    if (event.type === TRIP_REMOVED_EVENT) {
      if (event.refId) byId.delete(event.refId);
      continue;
    }
    const trip = tripFrom(event.refId, event.meta);
    if (trip) byId.set(trip.id, trip);
  }
  return [...byId.values()].sort((a, b) => a.startOn.localeCompare(b.startOn));
}

/** The trip under way on `day`, if any. */
export function tripOn(trips: readonly Trip[], day: string): Trip | null {
  return trips.find((trip) => trip.startOn <= day && day <= trip.endOn) ?? null;
}

/** The one Today and the Trips page lead with: under way, else the next one. */
export function leadTrip(trips: readonly Trip[], today: string): Trip | null {
  return tripOn(trips, today) ?? trips.find((trip) => trip.startOn > today) ?? null;
}

/** "Starts tomorrow", "Day 3 of 14", "Ended". */
export function tripWhen(trip: Trip, today: string): string {
  const until = daysBetween(today, trip.startOn);
  if (until > 1) return `Starts in ${until} days`;
  if (until === 1) return "Starts tomorrow";
  if (today > trip.endOn) return "Ended";
  if (until === 0) return "Starts today";
  if (today === trip.endOn) return "Last day";
  return `Day ${-until + 1} of ${daysBetween(trip.startOn, trip.endOn) + 1}`;
}

/** "Dec 21 to Jan 3". */
export function tripRange(trip: Pick<Trip, "startOn" | "endOn">): string {
  const label = (key: string) =>
    new Date(utc(key)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return trip.startOn === trip.endOn ? label(trip.startOn) : `${label(trip.startOn)} to ${label(trip.endOn)}`;
}

export function packingListName(tripName: string): string {
  return `Pack: ${tripName}`.slice(0, 40);
}
