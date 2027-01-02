// Saved places on the iPhone → timers. The phone watches the places you
// saved (their coordinates never leave it) and, when iOS wakes it for an
// arrival or a departure, sends the crossing by name together with its motion
// history. One catch-up then runs, in this order:
//
// 1. the crossings are recorded as location signals (the same ones iOS
//    Shortcuts send), so drives get their destination and walks from Home
//    are known to be from Home;
// 2. the motion catch-up (motion-confirmations.ts) closes forgotten timers
//    and logs drives and sure Arlo walks at the minutes the phone recorded;
// 3. leaving a place stops the timer that arriving there started;
// 4. arriving starts the planned block that is due, else the place's own
//    default (rules: `pickArrivalStart`). Home starts nothing, nor does the
//    place you slept last night.
//
// Every change is an event listed in "Filled in for you" with Undo.
// Composes services only (no prisma here).

import "server-only";
import { pickArrivalStart, type MotionSegment } from "@/lib/motion-trips";
import {
  applyAppMotionSync,
  MOTION_AUTO_STOPPED_EVENT,
  PLACE_AUTO_STARTED_EVENT,
  type MotionSyncResult,
} from "@/lib/motion-confirmations";
import {
  backingCalendarItemId,
  getCalendarItemCategoryIds,
  listCalendarItems,
} from "@/lib/services/calendar";
import { sleptAtPlace } from "@/lib/location";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listLocationSignalsBetween, recordLocationEvent } from "@/lib/services/location";
import { getRunningEntry, listEntriesBetween, startEntry, stopRunning } from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";
import { listTimeCategories } from "@/lib/services/time-categories";

const MINUTE = 60_000;
const DAY_MS = 24 * 60 * MINUTE;
/** The same crossing reported twice (two wake-ups) within this long is one. */
const DUPLICATE_MS = 2 * MINUTE;

export type PlaceCrossing = {
  place: string;
  kind: "arrive" | "leave";
  at: Date;
  /** What arriving here starts when no planned block is due. */
  starts?: { label: string; category: string | null } | null;
};

export type PhoneSyncResult = MotionSyncResult & {
  crossings: number;
  started: string | null;
  /** One line per change, for the phone's quiet notification. */
  lines: string[];
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const clock = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export async function applyPhoneSync(
  userId: string,
  input: {
    segments: MotionSegment[];
    crossings: PlaceCrossing[];
    /** What each saved place starts, so an arrival reported earlier can still be acted on. */
    places?: Array<{ place: string; starts: { label: string; category: string | null } | null }>;
  },
  now: Date = new Date(),
): Promise<PhoneSyncResult> {
  const since = new Date(now.getTime() - 2 * DAY_MS);
  const known = await listLocationSignalsBetween(userId, { from: since, to: now }).catch(() => []);
  const fresh: PlaceCrossing[] = [];
  for (const crossing of [...input.crossings].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const at = crossing.at.getTime();
    if (at > now.getTime() + MINUTE || at < since.getTime()) continue;
    const seen = [...known, ...fresh.map((item) => ({ place: item.place, kind: item.kind, occurredAt: item.at }))].some(
      (signal) =>
        signal.kind === crossing.kind &&
        same(signal.place, crossing.place) &&
        Math.abs(signal.occurredAt.getTime() - at) <= DUPLICATE_MS,
    );
    if (seen) continue;
    await recordLocationEvent(userId, { place: crossing.place, kind: crossing.kind, occurredAt: crossing.at });
    fresh.push(crossing);
  }

  const before = await getRunningEntry(userId);
  const motion = await applyAppMotionSync(userId, input.segments, now);
  const lines: string[] = [];
  if (motion.stopped > 0 && before) lines.push(`Stopped ${before.label}`);
  if (motion.logged > 0) lines.push(motion.logged === 1 ? "Logged a trip" : `Logged ${motion.logged} trips`);

  // Leaving stops only the timer that arriving at that same place started.
  for (const leave of fresh.filter((crossing) => crossing.kind === "leave")) {
    try {
      const running = await getRunningEntry(userId);
      if (!running || running.startedAt.getTime() >= leave.at.getTime()) continue;
      const starts = await listEventsOfTypeSince(userId, PLACE_AUTO_STARTED_EVENT, since);
      const mine = starts.find((event) => {
        const meta = (event.meta ?? {}) as { place?: unknown };
        return event.refId === running.id && typeof meta.place === "string" && same(meta.place, leave.place);
      });
      if (!mine) continue;
      await stopRunning(userId, leave.at);
      await recordEvent({
        userId,
        tool: "location",
        type: MOTION_AUTO_STOPPED_EVENT,
        refId: running.id,
        meta: { label: running.label, at: leave.at.toISOString(), reason: "left_place", place: leave.place },
      });
      lines.push(`Stopped ${running.label} at ${clock(leave.at)}`);
    } catch (error) {
      console.error("[places] leave step failed", error);
    }
  }

  // Only the latest arrival can start something: earlier ones are history.
  // It doesn't have to be new: the phone's motion record runs a few minutes
  // behind, so the first wake-up can find the old timer still running and
  // the drive not yet known. The next sync closes those, and the arrival is
  // looked at again here (it starts at most once: `startForArrival`).
  let started: string | null = null;
  const all = [
    ...known.map((signal) => ({ place: signal.place, kind: signal.kind, at: signal.occurredAt })),
    ...fresh,
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const latest = all.filter((crossing) => crossing.kind === "arrive").at(-1);
  const arrival: PlaceCrossing | undefined = latest && {
    ...latest,
    starts:
      fresh.find((crossing) => crossing.kind === "arrive" && crossing.at.getTime() === latest.at.getTime())?.starts ??
      input.places?.find((item) => same(item.place, latest.place))?.starts ??
      null,
  };
  if (arrival) {
    try {
      const begun = await startForArrival(userId, arrival, all, now);
      if (begun) {
        started = begun.label;
        lines.push(`Started ${begun.label} at ${clock(begun.at)}`);
      }
    } catch (error) {
      console.error("[places] arrival step failed", error);
    }
  }
  return { ...motion, crossings: fresh.length, started, lines };
}

async function startForArrival(
  userId: string,
  arrival: PlaceCrossing,
  fresh: PlaceCrossing[],
  now: Date,
): Promise<{ label: string; at: Date } | null> {
  const arrivalAt = arrival.at.toISOString();
  const [running, entries, items, earlier] = await Promise.all([
    getRunningEntry(userId),
    listEntriesBetween(userId, { from: new Date(arrival.at.getTime() - 12 * 60 * MINUTE), to: now }),
    listCalendarItems(userId, {
      from: new Date(arrival.at.getTime() - 6 * 60 * MINUTE),
      to: new Date(arrival.at.getTime() + 60 * MINUTE),
    }).catch(() => []),
    listEventsOfTypeSince(userId, PLACE_AUTO_STARTED_EVENT, new Date(arrival.at.getTime() - MINUTE)),
  ]);
  // Already started for this arrival (even if it was undone since): once only.
  if (earlier.some((event) => (event.meta as { arrivalAt?: unknown } | null)?.arrivalAt === arrivalAt)) return null;
  const events = items.filter(
    (event) => !event.allDay && event.status !== "cancelled" && event.sourceTool !== "rhythm",
  );
  const linked = new Set(entries.map((entry) => entry.calendarEventId).filter((id): id is string => Boolean(id)));
  const pick = pickArrivalStart({
    place: arrival.place,
    arrivedAt: arrival.at,
    now,
    hasRunningTimer: Boolean(running),
    leftSince: fresh.some(
      (crossing) => crossing.kind === "leave" && same(crossing.place, arrival.place) && crossing.at > arrival.at,
    ),
    sleptHere: sleptAtPlace(
      arrival.place,
      fresh.map((crossing) => ({ place: crossing.place, kind: crossing.kind, occurredAt: crossing.at })),
      arrival.at,
    ),
    events,
    linkedEventIds: new Set(events.filter((event) => linked.has(backingCalendarItemId(event.id))).map((event) => event.id)),
    placeDefault: arrival.starts ?? null,
  });
  if (!pick) return null;
  // An entry begun since the arrival means you handled it yourself.
  if (entries.some((entry) => entry.startedAt.getTime() >= arrival.at.getTime() - MINUTE)) return null;
  // The place reports you a little before the car stops: start where the
  // drive that brought you ended, so no minute is counted twice.
  const lastEnd = Math.max(
    0,
    ...entries
      .map((entry) => entry.endedAt?.getTime() ?? 0)
      .filter((end) => end > arrival.at.getTime() && end <= arrival.at.getTime() + 10 * MINUTE && end <= now.getTime()),
  );
  const startsAt = lastEnd > 0 ? new Date(lastEnd) : pick.startsAt;

  let category = pick.category;
  if (pick.calendarEventId && !category) {
    const [ids, categories] = await Promise.all([
      getCalendarItemCategoryIds(userId, [pick.calendarEventId]),
      listTimeCategories(userId, { includeHidden: true }),
    ]).catch(() => [new Map<string, string>(), []] as const);
    const id = ids.get(pick.calendarEventId);
    category = (id ? categories.find((record) => record.id === id)?.name : null) ?? arrival.starts?.category ?? null;
  }
  const entry = await startEntry(userId, { label: pick.label, category, startedAt: startsAt, source: "arrival" });
  if (pick.calendarEventId) {
    await setEntryCalendarLink(userId, entry.id, pick.calendarEventId).catch((error) =>
      console.error("[places] calendar link failed", error),
    );
  }
  await recordEvent({
    userId,
    tool: "location",
    type: PLACE_AUTO_STARTED_EVENT,
    refId: entry.id,
    meta: {
      label: pick.label,
      at: startsAt.toISOString(),
      place: arrival.place,
      arrivalAt,
      ...(pick.calendarEventId ? { calendarEventId: pick.calendarEventId } : {}),
    },
  });
  return { label: pick.label, at: startsAt };
}
