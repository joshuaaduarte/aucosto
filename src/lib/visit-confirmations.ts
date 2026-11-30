// Place visits → one-tap time entries. Sits beside event-confirmations.ts and
// feeds the same "Did these happen?" card. Composes the location, time and
// events services only (no prisma here). Pure rules: src/lib/location-visits.ts.

import "server-only";
import {
  deriveVisits,
  guessPlaceCategory,
  pendingVisits,
  type PlaceVisit,
} from "@/lib/location-visits";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listLocationSignalsBetween } from "@/lib/services/location";
import { createPastEntry, listEntriesBetween } from "@/lib/services/time";

export const VISIT_LOGGED_EVENT = "location.visit_logged";
export const VISIT_SKIPPED_EVENT = "location.visit_skipped";

function startOfYesterday(now: Date) {
  const day = new Date(now);
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Signals from a little before the window, so a visit spanning its start pairs up. */
async function visitsSince(userId: string, since: Date, now: Date): Promise<PlaceVisit[]> {
  const from = new Date(since.getTime() - 14 * 60 * 60 * 1000);
  return deriveVisits(await listLocationSignalsBetween(userId, { from, to: now }));
}

/** Ended, unanswered, untracked visits since the start of yesterday. Never throws. */
export async function loadPendingVisits(
  userId: string,
  now: Date = new Date(),
  options: { limit?: number } = {},
): Promise<PlaceVisit[]> {
  const since = startOfYesterday(now);
  try {
    const visits = await visitsSince(userId, since, now);
    if (visits.length === 0) return [];
    const [entries, logged, skipped] = await Promise.all([
      listEntriesBetween(userId, { from: since, to: now }),
      listEventsOfTypeSince(userId, VISIT_LOGGED_EVENT, since),
      listEventsOfTypeSince(userId, VISIT_SKIPPED_EVENT, since),
    ]);
    const answeredIds = new Set(
      [...logged, ...skipped].map((event) => event.refId).filter((id): id is string => Boolean(id)),
    );
    return pendingVisits({ visits, entries, answeredIds, now, since, limit: options.limit });
  } catch (error) {
    console.error("[visits] load failed", error);
    return [];
  }
}

/** Log one visit as a time entry. The id must match a visit the signals still show. */
export async function confirmVisit(
  userId: string,
  visitId: string,
  now: Date = new Date(),
): Promise<{ entryId: string; title: string }> {
  const since = new Date(now);
  since.setDate(since.getDate() - 7);
  const visit = (await visitsSince(userId, since, now)).find((candidate) => candidate.id === visitId);
  if (!visit) throw new Error("That visit isn't in your place history any more.");

  const entry = await createPastEntry(userId, {
    label: visit.place,
    category: guessPlaceCategory(visit.place),
    startedAt: visit.startsAt,
    endedAt: visit.endsAt,
  });
  await recordEvent({
    userId,
    tool: "location",
    type: VISIT_LOGGED_EVENT,
    refId: visit.id,
    meta: { place: visit.place, entryId: entry.id },
  });
  return { entryId: entry.id, title: visit.place };
}

/** "Skip" — remembered so the visit doesn't come back. */
export async function skipVisit(userId: string, visitId: string): Promise<void> {
  await recordEvent({ userId, tool: "location", type: VISIT_SKIPPED_EVENT, refId: visitId });
}
