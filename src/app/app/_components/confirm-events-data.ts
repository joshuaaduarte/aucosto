import "server-only";
import { formatConfirmWhen } from "@/lib/confirm-events";
import { loadPendingConfirmations } from "@/lib/event-confirmations";
import { loadPendingHealthBlocks } from "@/lib/health-confirmations";
import { loadPendingVisits } from "@/lib/visit-confirmations";
import type { ConfirmRow } from "./confirm-events-card";

/**
 * Rows for the "Did these happen?" card: ended calendar events, place visits
 * and Apple Health workouts / meditation. Never throws.
 */
export async function loadConfirmRows(
  userId: string,
  now: Date,
  limit = 6,
): Promise<ConfirmRow[]> {
  const [pending, visits, health] = await Promise.all([
    loadPendingConfirmations(userId, now, { limit }),
    loadPendingVisits(userId, now, { limit }),
    loadPendingHealthBlocks(userId, now, { limit }),
  ]);
  const rows = [
    ...pending.map((row) => ({
      id: row.id,
      title: row.title,
      when: formatConfirmWhen(row, now),
      minutes: row.minutes,
      linked: row.sourceTool === "feed",
      startsAtIso: row.startsAt.toISOString(),
      endsAtIso: row.endsAt.toISOString(),
      endsAt: row.endsAt.getTime(),
    })),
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
  ];
  rows.sort((a, b) => b.endsAt - a.endsAt);
  return rows.slice(0, limit).map((row) => {
    const { endsAt, ...rest } = row;
    void endsAt;
    return rest;
  });
}
