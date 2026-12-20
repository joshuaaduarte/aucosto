import "server-only";
import { formatConfirmWhen } from "@/lib/confirm-events";
import { loadPendingConfirmations } from "@/lib/event-confirmations";
import { loadPendingHealthBlocks } from "@/lib/health-confirmations";
import { loadPendingTrips } from "@/lib/motion-confirmations";
import { matchTripsToEvents } from "@/lib/motion-trips";
import { listStops } from "@/lib/services/stops";
import { loadPendingVisits } from "@/lib/visit-confirmations";
import type { ConfirmRow } from "./confirm-events-card";

/**
 * Rows for the "Did these happen?" card: ended calendar events, place visits,
 * Apple Health workouts / meditation, and drives / walks from the phone's
 * motion history. A trip that is a planned block ("Commute" and a drive at
 * about that time) folds into the block's row with the phone's times, so
 * one tap logs the plan's title at what really happened. Never throws.
 */
export async function loadConfirmRows(
  userId: string,
  now: Date,
  limit = 6,
): Promise<ConfirmRow[]> {
  const [pending, allVisits, health, trips, stops] = await Promise.all([
    loadPendingConfirmations(userId, now, { limit }),
    loadPendingVisits(userId, now, { limit }),
    loadPendingHealthBlocks(userId, now, { limit }),
    loadPendingTrips(userId, now, { limit: limit * 2 }),
    listStops(userId, new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)),
  ]);
  // A phone that sends its stops asks about them in "Your day" instead.
  const visits = allVisits.filter(
    (visit) => !stops.some((stop) => Math.abs(stop.arrivedAt.getTime() - visit.startsAt.getTime()) <= 15 * 60 * 1000),
  );
  const tripByEvent = matchTripsToEvents(trips, pending);
  const matchedTripIds = new Set([...tripByEvent.values()].map((trip) => trip.id));
  const overlaps = (a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) =>
    a.startsAt < b.endsAt && a.endsAt > b.startsAt;
  const rows = [
    ...pending.map((row) => {
      const trip = tripByEvent.get(row.id);
      return {
        id: row.id,
        title: row.title,
        when: formatConfirmWhen(row, now),
        minutes: row.minutes,
        linked: row.sourceTool === "feed",
        startsAtIso: row.startsAt.toISOString(),
        endsAtIso: row.endsAt.toISOString(),
        ...(trip
          ? {
              actual: {
                startsAtIso: trip.startsAt.toISOString(),
                endsAtIso: trip.endsAt.toISOString(),
                when: formatConfirmWhen(trip, now),
                minutes: trip.minutes,
              },
            }
          : {}),
        endsAt: row.endsAt.getTime(),
      };
    }),
    // A place visit that overlaps a calendar event is the same block of time:
    // the event wins, since it carries a better title.
    ...visits
      .filter(
        (visit) =>
          !pending.some(
            (event) => event.startsAt < visit.endsAt && event.endsAt > visit.startsAt,
          ),
      )
      .map((visit) => ({
        id: visit.id,
        title: visit.place,
        when: formatConfirmWhen(visit, now),
        minutes: visit.minutes,
        linked: false,
        fromPlace: true,
        endsAt: visit.endsAt.getTime(),
      })),
    // A workout during a calendar event is already covered by the event.
    ...health
      .filter(
        (block) =>
          !pending.some(
            (event) => event.startsAt < block.endsAt && event.endsAt > block.startsAt,
          ),
      )
      .map((block) => ({
        id: block.id,
        title: block.label,
        when: formatConfirmWhen(block, now),
        minutes: block.minutes,
        linked: false,
        fromHealth: true,
        endsAt: block.endsAt.getTime(),
      })),
    // A trip during another kind of planned block, a place visit or a
    // workout is that thing already (the walk to a meeting, a run Health saw).
    ...trips
      .filter(
        (trip) =>
          !matchedTripIds.has(trip.id) &&
          !pending.some((event) => overlaps(event, trip)) &&
          !visits.some((visit) => overlaps(visit, trip)) &&
          !health.some((block) => overlaps(block, trip)),
      )
      .map((trip) => ({
        id: trip.id,
        title: trip.label,
        when: formatConfirmWhen(trip, now),
        minutes: trip.minutes,
        linked: false,
        fromMotion: true,
        ...(trip.carves.length > 0 ? { carves: trip.carves.join(" and ") } : {}),
        endsAt: trip.endsAt.getTime(),
      })),
  ];
  rows.sort((a, b) => b.endsAt - a.endsAt);
  return rows.slice(0, limit).map((row) => {
    const { endsAt, ...rest } = row;
    void endsAt;
    return rest;
  });
}
