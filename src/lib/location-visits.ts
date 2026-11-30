// Place visits — pure logic that turns arrive/leave signals into draft time
// blocks ("Gym, 6:12–7:05 PM") the hub offers to log with one tap.
//
// A visit starts at an `arrive` and ends at the next `leave` for that place,
// or at the next `arrive` somewhere else (a missed exit). The same endpoint
// also takes phone triggers that aren't places (a Focus mode turning on and
// off, connecting to the car), so "place" here is just a name.
//
// No DB access — tested in tests/location-visits.test.ts.

import type { LocationKind } from "@/lib/location";

export type VisitSignal = { place: string; kind: LocationKind; occurredAt: Date };

export type PlaceVisit = {
  /** Stable id: "visit:<startMs>:<endMs>:<place>". */
  id: string;
  place: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
};

/** Shorter than this is a drive-by, not time spent. */
const MIN_MINUTES = 15;
/** Longer than this means an exit was missed, not a real stay. */
const MAX_MINUTES = 14 * 60;

const VISIT_PREFIX = "visit:";

export function isVisitId(id: string): boolean {
  return id.startsWith(VISIT_PREFIX);
}

function visitId(place: string, start: Date, end: Date): string {
  return `${VISIT_PREFIX}${start.getTime()}:${end.getTime()}:${place}`;
}

function samePlace(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Being at home isn't an activity worth logging as time. */
export function isHomePlace(place: string): boolean {
  return /^(my |the )?(home|house|apartment|loft|condo)$/i.test(place.trim());
}

/**
 * A preset time category for a place name, or null when the name says
 * nothing. Only a starting guess: the entry can be edited after logging.
 */
export function guessPlaceCategory(place: string): string | null {
  const name = place.toLowerCase();
  if (/\b(gym|fitness|crossfit|yoga|pool|climbing|track|run|workout)\b/.test(name)) return "exercise";
  if (/\b(office|work|lab|studio|coworking|deep work|focus)\b/.test(name)) return "work";
  if (/\b(car|commute|drive|driving|train|bus)\b/.test(name)) return "commute";
  if (/\b(store|grocery|groceries|market|costco|target|errand|errands|pharmacy)\b/.test(name)) return "errands";
  return null;
}

/** Completed visits from signals in any order. Open visits are left out. */
export function deriveVisits(signals: VisitSignal[]): PlaceVisit[] {
  const ordered = [...signals].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const visits: PlaceVisit[] = [];
  let open: { place: string; at: Date } | null = null;

  const close = (end: Date) => {
    if (!open) return;
    const minutes = Math.round((end.getTime() - open.at.getTime()) / 60000);
    if (minutes >= MIN_MINUTES && minutes <= MAX_MINUTES) {
      visits.push({
        id: visitId(open.place, open.at, end),
        place: open.place,
        startsAt: open.at,
        endsAt: end,
        minutes,
      });
    }
    open = null;
  };

  for (const signal of ordered) {
    const place = signal.place.trim();
    if (!place) continue;
    if (signal.kind === "arrive") {
      // A repeat arrival at the same place is a geofence re-trigger: keep the first.
      if (open && samePlace(open.place, place)) continue;
      close(signal.occurredAt);
      open = { place, at: signal.occurredAt };
    } else if (open && samePlace(open.place, place)) {
      close(signal.occurredAt);
    }
  }
  return visits;
}

function overlapMs(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Visits still worth asking about: ended since `since`, not at home, not
 * already answered, and not already half covered by tracked time.
 */
export function pendingVisits(input: {
  visits: PlaceVisit[];
  entries: Array<{ startedAt: Date; endedAt: Date | null }>;
  answeredIds: Set<string>;
  now: Date;
  since: Date;
  limit?: number;
}): PlaceVisit[] {
  const nowMs = input.now.getTime();
  const sinceMs = input.since.getTime();
  const out = input.visits.filter((visit) => {
    if (isHomePlace(visit.place) || input.answeredIds.has(visit.id)) return false;
    const start = visit.startsAt.getTime();
    const end = visit.endsAt.getTime();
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
