// Pure helpers for location signals (no DB — the service layer wraps these).
// Events are arrive/leave markers at named places, posted by iOS Shortcuts
// geofence automations. See docs/location-signals.md.

export type LocationKind = "arrive" | "leave";

export type LocationEventLike = {
  place: string;
  kind: LocationKind;
  occurredAt: Date;
};

export type CurrentPlace = {
  place: string;
  since: Date;
};

/** Ignore an "arrive" older than this — assume the geofence missed the exit. */
export const CURRENT_PLACE_MAX_AGE_HOURS = 18;

/**
 * Where the user is right now, from newest-first events: the latest event
 * wins — an `arrive` pins the place, a `leave` (or nothing recent) means
 * "out and about". Stale arrivals (older than CURRENT_PLACE_MAX_AGE_HOURS)
 * don't count, so a missed exit event can't say "at the gym" all week.
 */
export function deriveCurrentPlace(
  eventsNewestFirst: LocationEventLike[],
  now: Date,
): CurrentPlace | null {
  const latest = eventsNewestFirst[0];
  if (!latest || latest.kind !== "arrive") return null;
  const ageMs = now.getTime() - latest.occurredAt.getTime();
  if (ageMs < 0 || ageMs > CURRENT_PLACE_MAX_AGE_HOURS * 3_600_000) return null;
  return { place: latest.place, since: latest.occurredAt };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Whether you slept at this place the night before `at`: where the signals
 * put you at 3 AM. Walking back into the house you're staying at says nothing
 * about what you're doing, so it's treated like coming Home. When no signal
 * reaches back that far, a first signal that *leaves* the place means you
 * were there.
 */
export function sleptAtPlace(place: string, events: LocationEventLike[], at: Date): boolean {
  const night = new Date(at);
  night.setHours(3, 0, 0, 0);
  if (night > at) night.setDate(night.getDate() - 1);
  const sorted = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const before = sorted.filter((event) => event.occurredAt <= night).at(-1);
  if (before) return before.kind === "arrive" && sameName(before.place, place);
  const after = sorted.find((event) => event.occurredAt < at);
  return after?.kind === "leave" && sameName(after.place, place);
}
