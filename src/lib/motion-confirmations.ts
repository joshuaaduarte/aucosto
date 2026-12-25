// Drives, walks and rides from the iPhone's motion history → one-tap time
// entries. Sits beside health-confirmations.ts and visit-confirmations.ts and
// feeds the same "Did these happen?" card. Composes the events, location and
// time services only (no prisma here). Pure rules: src/lib/motion-trips.ts.
//
// Drives are logged, and forgotten timers stopped, without a tap (the
// catch-up; each change is undoable from the hub's "Filled in for you").
// Runs too. Other walks and rides wait for a tap.
//
// Trips aren't stored in a table of their own: each sync that finds new ones
// records one `location.motion_synced` event listing them, and the card reads
// them back from the event log. Raw motion segments are never stored.

import "server-only";
import {
  broadEntriesOver,
  deriveTrips,
  motionSyncSummary,
  freshTrips,
  matchTripsToEvents,
  MOTION_NOTE,
  pendingTrips,
  planCatchUp,
  type MotionSegment,
  type MotionTrip,
  type TripKind,
} from "@/lib/motion-trips";
import {
  backingCalendarItemId,
  getCalendarItemCategoryIds,
  listCalendarItems,
} from "@/lib/services/calendar";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listLocationSignalsBetween } from "@/lib/services/location";
import {
  createPastEntry,
  deleteEntry,
  getRunningEntry,
  getTimeEntry,
  listEntriesBetween,
  resumeEntry,
  startEntry,
  stopRunning,
  updateEntry,
} from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";
import { listTripDays } from "@/lib/services/trips";
import { localDayKey } from "@/lib/plan-baseline";
import { listTimeCategories } from "@/lib/services/time-categories";
import { TIMER_AUTO_STOPPED_EVENT, UNDO_KEEPS_GOING_MINUTES } from "@/lib/timer-autostop";
import { OVERRUN_SNOOZED_EVENT } from "@/lib/timer-overrun";

export const MOTION_SYNCED_EVENT = "location.motion_synced";
export const MOTION_TRIP_LOGGED_EVENT = "location.trip_logged";
export const MOTION_TRIP_SKIPPED_EVENT = "location.trip_skipped";
/** One per sync at most every 30 minutes: what the phone sent, in a few numbers. */
export const MOTION_CHECKED_EVENT = "location.motion_checked";
const CHECKED_MIN_GAP_MS = 30 * 60 * 1000;
export const MOTION_AUTO_STOPPED_EVENT = "location.auto_stopped";
export const MOTION_AUTO_LOGGED_EVENT = "location.auto_logged";
export const MOTION_AUTO_UNDONE_EVENT = "location.auto_undone";
/** A timer started because you arrived at a saved place (src/lib/place-timers.ts). */
export const PLACE_AUTO_STARTED_EVENT = "location.auto_started";
/** "Resume" on a timer a walk interrupted. */
export const MOTION_AUTO_RESUMED_EVENT = "location.auto_resumed";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the app sends motion, and how long trips stay on offer. */
const LOOKBACK_MS = 3 * DAY_MS;

type StoredTrip = { id: string; kind: TripKind; label: string; category: string; start: string; end: string; sure?: boolean };

function toStored(trip: MotionTrip): StoredTrip {
  return {
    id: trip.id,
    kind: trip.kind,
    label: trip.label,
    category: trip.category,
    start: trip.startsAt.toISOString(),
    end: trip.endsAt.toISOString(),
    ...(trip.sure ? { sure: true } : {}),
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
    ...(trip.sure === true || kind === "drive" ? { sure: true } : {}),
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

export type MotionSyncResult = { trips: number; newTrips: number; stopped: number; logged: number };

/** A planned block a drive is ("Commute"), with the category it carries. */
async function plannedBlocksFor(
  userId: string,
  trips: MotionTrip[],
  linkedIds: Set<string>,
): Promise<Map<string, { id: string; title: string; category: string | null }>> {
  const out = new Map<string, { id: string; title: string; category: string | null }>();
  if (trips.length === 0) return out;
  try {
    const from = new Date(Math.min(...trips.map((trip) => trip.startsAt.getTime())) - 2 * 60 * 60 * 1000);
    const to = new Date(Math.max(...trips.map((trip) => trip.endsAt.getTime())) + 2 * 60 * 60 * 1000);
    const events = (await listCalendarItems(userId, { from, to })).filter(
      (event) =>
        !event.allDay &&
        event.status !== "cancelled" &&
        event.sourceTool !== "rhythm" &&
        // A block that already has time linked to it has its actual.
        !linkedIds.has(backingCalendarItemId(event.id)),
    );
    const byEvent = matchTripsToEvents(trips, events);
    if (byEvent.size === 0) return out;
    const [categoryIds, categories] = await Promise.all([
      getCalendarItemCategoryIds(userId, [...byEvent.keys()]),
      listTimeCategories(userId, { includeHidden: true }),
    ]);
    for (const event of events) {
      const trip = byEvent.get(event.id);
      if (!trip) continue;
      const categoryId = categoryIds.get(event.id) ?? null;
      out.set(trip.id, {
        id: event.id,
        title: event.title,
        category: categoryId ? (categories.find((record) => record.id === categoryId)?.name ?? null) : null,
      });
    }
  } catch (error) {
    console.error("[motion] planned-block lookup failed", error);
  }
  return out;
}

/**
 * Apply one sync from the app: record the new trips, then catch up (rules:
 * `planCatchUp`). A timer still running when you drove off stops at the
 * minute you left; a timer that was the trip stops when it ended; a drive
 * nothing covers is logged, under the planned block's name and linked to it
 * when one matches. Each change is an event the hub lists with Undo. Walks
 * and rides wait in "Did these happen?". Safe to repeat: a trip already
 * recorded is skipped.
 */
export async function applyAppMotionSync(
  userId: string,
  segments: MotionSegment[],
  now: Date = new Date(),
): Promise<MotionSyncResult> {
  const recentMs = now.getTime() - LOOKBACK_MS;
  const [signals, tripDays] = await Promise.all([
    listLocationSignalsBetween(userId, { from: new Date(recentMs - DAY_MS), to: now }).catch(() => []),
    listTripDays(userId).then((days) => new Set(days)),
  ]);
  const trips = deriveTrips(segments, now, signals, (at) => tripDays.has(localDayKey(at))).filter((trip) => trip.endsAt.getTime() >= recentMs);
  const known = await storedTripsSince(userId, new Date(recentMs - DAY_MS));
  const fresh = freshTrips(trips, known);
  await recordMotionChecked(userId, segments, trips.length, fresh.length, now);
  if (fresh.length === 0) return { trips: trips.length, newTrips: 0, stopped: 0, logged: 0 };

  const from = new Date(Math.min(...fresh.map((trip) => trip.startsAt.getTime())) - DAY_MS);
  const [runningEntry, entries] = await Promise.all([
    getRunningEntry(userId),
    listEntriesBetween(userId, { from, to: now }),
  ]);
  const steps = planCatchUp({
    trips: fresh,
    running: runningEntry
      ? { id: runningEntry.id, label: runningEntry.label, category: runningEntry.category, startedAt: runningEntry.startedAt }
      : null,
    entries: entries.filter((entry) => entry.endedAt),
    now,
  });
  const linkedIds = new Set(
    entries.map((entry) => entry.calendarEventId).filter((id): id is string => Boolean(id)),
  );
  const blocks = await plannedBlocksFor(
    userId,
    steps.flatMap((step) => (step.type === "log" ? [step.trip] : [])),
    linkedIds,
  );

  let stopped = 0;
  let logged = 0;
  for (const step of steps) {
    try {
      if (step.type === "stop") {
        await stopRunning(userId, step.at);
        await recordEvent({
          userId,
          tool: "location",
          type: MOTION_AUTO_STOPPED_EVENT,
          refId: step.entryId,
          meta: {
            label: step.label,
            at: step.at.toISOString(),
            reason: step.reason,
            tripId: step.trip.id,
            kind: step.trip.kind,
            ...(step.resumeAt ? { resumeAt: step.resumeAt.toISOString() } : {}),
          },
        });
        stopped += 1;
      } else {
        const { trip } = step;
        const block = blocks.get(trip.id);
        const label = block?.title ?? trip.label;
        const entry = await createPastEntry(userId, {
          label,
          category: block?.category ?? trip.category,
          notes: MOTION_NOTE,
          startedAt: trip.startsAt,
          endedAt: trip.endsAt,
        });
        if (block) {
          await setEntryCalendarLink(userId, entry.id, block.id).catch((error) =>
            console.error("[motion] calendar link failed", error),
          );
        }
        await recordEvent({
          userId,
          tool: "location",
          type: MOTION_AUTO_LOGGED_EVENT,
          refId: entry.id,
          meta: {
            label,
            start: trip.startsAt.toISOString(),
            end: trip.endsAt.toISOString(),
            tripId: trip.id,
            kind: trip.kind,
            ...(block ? { calendarEventId: block.id } : {}),
          },
        });
        await recordEvent({
          userId,
          tool: "location",
          type: MOTION_TRIP_LOGGED_EVENT,
          refId: trip.id,
          meta: { label, entryId: entry.id, auto: true },
        });
        logged += 1;
      }
    } catch (error) {
      console.error("[motion] catch-up step failed", { type: step.type }, error);
    }
  }

  // Recorded last: if a step failed above, the same trips come round again
  // next sync, and tracked time already covering a drive keeps it from
  // being logged twice.
  await recordEvent({
    userId,
    tool: "location",
    type: MOTION_SYNCED_EVENT,
    meta: { trips: fresh.slice(0, 60).map(toStored) },
  });
  return { trips: trips.length, newTrips: fresh.length, stopped, logged };
}

/** Leave a trace of the sync (see `motionSyncSummary`). Never throws. */
async function recordMotionChecked(
  userId: string,
  segments: MotionSegment[],
  trips: number,
  newTrips: number,
  now: Date,
): Promise<void> {
  try {
    if (newTrips === 0) {
      const latest = await findLatestEvent(userId, MOTION_CHECKED_EVENT);
      // A sync that brought segments right after one that brought none is
      // worth its own trace: the empty one must not hide it.
      const latestEmpty = ((latest?.meta ?? {}) as { segments?: unknown }).segments === 0;
      const recent = latest && now.getTime() - latest.at.getTime() < CHECKED_MIN_GAP_MS;
      if (recent && !(latestEmpty && segments.length > 0)) return;
    }
    await recordEvent({
      userId,
      tool: "location",
      type: MOTION_CHECKED_EVENT,
      meta: { ...motionSyncSummary(segments, now), trips, newTrips },
    });
  } catch (error) {
    console.error("[motion] sync trace not recorded", error);
  }
}

export type MotionSyncTrace = {
  at: string;
  segments: number;
  newestSegmentEnd: string | null;
  drivingMinutes24h: number;
  walkingMinutes24h: number;
  /** Trips the rules made of those segments (last three days), and how many were new. */
  trips: number;
  newTrips: number;
};

export type SeenTrip = {
  id: string;
  kind: TripKind;
  label: string;
  startsAt: string;
  endsAt: string;
  minutes: number;
  /** logged = it is a time entry; skipped = dismissed; open = not answered (on offer, or already covered by tracked time). */
  status: "logged" | "skipped" | "open";
};

/**
 * Everything the phone's motion syncs produced since the start of yesterday,
 * answered or not, plus the last sync's trace. Read only; for agents.
 */
export async function loadMotionOverview(
  userId: string,
  now: Date = new Date(),
): Promise<{ lastSync: MotionSyncTrace | null; seen: SeenTrip[] }> {
  const since = startOfYesterday(now);
  const [latest, trips, logged, skipped] = await Promise.all([
    findLatestEvent(userId, MOTION_CHECKED_EVENT),
    storedTripsSince(userId, new Date(since.getTime() - LOOKBACK_MS)),
    listEventsOfTypeSince(userId, MOTION_TRIP_LOGGED_EVENT, new Date(since.getTime() - LOOKBACK_MS)),
    listEventsOfTypeSince(userId, MOTION_TRIP_SKIPPED_EVENT, new Date(since.getTime() - LOOKBACK_MS)),
  ]);
  const loggedIds = new Set(logged.map((event) => event.refId));
  const skippedIds = new Set(skipped.map((event) => event.refId));
  const meta = (latest?.meta ?? {}) as Partial<MotionSyncTrace>;
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  return {
    lastSync: latest
      ? {
          at: latest.at.toISOString(),
          segments: count(meta.segments),
          newestSegmentEnd: typeof meta.newestSegmentEnd === "string" ? meta.newestSegmentEnd : null,
          drivingMinutes24h: count(meta.drivingMinutes24h),
          walkingMinutes24h: count(meta.walkingMinutes24h),
          trips: count(meta.trips),
          newTrips: count(meta.newTrips),
        }
      : null,
    seen: trips
      .filter((trip) => trip.endsAt >= since)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((trip) => ({
        id: trip.id,
        kind: trip.kind,
        label: trip.label,
        startsAt: trip.startsAt.toISOString(),
        endsAt: trip.endsAt.toISOString(),
        minutes: trip.minutes,
        status: loggedIds.has(trip.id) ? "logged" : skippedIds.has(trip.id) ? "skipped" : "open",
      })),
  };
}

// ── "Filled in for you": what the catch-up changed, with Undo ────────────

export type PhoneChange = {
  /** The event's id: what Undo is called with. */
  id: string;
  kind: "stopped" | "logged" | "started";
  entryId: string;
  label: string;
  /** stopped: when the timer was ended. logged: the trip's window. started: when you arrived. */
  at: Date;
  endsAt: Date | null;
  /** "left_place": you left the saved place that had started it. "ran_long": a forgotten timer stopped itself. */
  reason: "left" | "arrived" | "left_place" | "ran_long" | null;
  tripKind: TripKind;
  linked: boolean;
  /** The saved place behind a start, or a stop on leaving it. */
  place: string | null;
  /** A walk interrupted this timer: it can pick up again from here. */
  resumeAt: Date | null;
  /** ran_long: the entry's notes before the stop added "(est.)", put back on Undo. */
  notesBefore?: string | null;
};

function toChange(event: { id: string; type: string; refId: string | null; meta: unknown }): PhoneChange | null {
  const meta = (event.meta ?? {}) as Record<string, unknown>;
  if (!event.refId || typeof meta.label !== "string") return null;
  const tripKind: TripKind = meta.kind === "walk" || meta.kind === "ride" ? meta.kind : "drive";
  const place = typeof meta.place === "string" ? meta.place : null;
  if (event.type === PLACE_AUTO_STARTED_EVENT) {
    const at = new Date(String(meta.at));
    if (Number.isNaN(at.getTime())) return null;
    return {
      id: event.id,
      kind: "started",
      entryId: event.refId,
      label: meta.label,
      at,
      endsAt: null,
      reason: null,
      tripKind,
      linked: typeof meta.calendarEventId === "string",
      place,
      resumeAt: null,
    };
  }
  if (event.type === TIMER_AUTO_STOPPED_EVENT) {
    const at = new Date(String(meta.at));
    if (Number.isNaN(at.getTime())) return null;
    return {
      id: event.id,
      kind: "stopped",
      entryId: event.refId,
      label: meta.label,
      at,
      endsAt: null,
      reason: "ran_long",
      tripKind,
      linked: false,
      place: null,
      resumeAt: null,
      notesBefore: typeof meta.notesBefore === "string" ? meta.notesBefore : null,
    };
  }
  if (event.type === MOTION_AUTO_STOPPED_EVENT) {
    const at = new Date(String(meta.at));
    if (Number.isNaN(at.getTime())) return null;
    return {
      id: event.id,
      kind: "stopped",
      entryId: event.refId,
      label: meta.label,
      at,
      endsAt: null,
      reason: meta.reason === "arrived" ? "arrived" : meta.reason === "left_place" ? "left_place" : "left",
      tripKind,
      linked: false,
      place,
      resumeAt: (() => {
        const resumeAt = typeof meta.resumeAt === "string" ? new Date(meta.resumeAt) : null;
        return resumeAt && !Number.isNaN(resumeAt.getTime()) ? resumeAt : null;
      })(),
    };
  }
  const at = new Date(String(meta.start));
  const endsAt = new Date(String(meta.end));
  if (Number.isNaN(at.getTime()) || Number.isNaN(endsAt.getTime())) return null;
  return {
    id: event.id,
    kind: "logged",
    entryId: event.refId,
    label: meta.label,
    at,
    endsAt,
    reason: null,
    tripKind,
    linked: typeof meta.calendarEventId === "string",
    place,
    resumeAt: null,
  };
}

/** Changes the phone made since `since` that haven't been undone, newest first. Never throws. */
export async function loadPhoneChanges(userId: string, since: Date): Promise<PhoneChange[]> {
  try {
    const [stops, logs, starts, undone, resumed, ranLong] = await Promise.all([
      listEventsOfTypeSince(userId, MOTION_AUTO_STOPPED_EVENT, since),
      listEventsOfTypeSince(userId, MOTION_AUTO_LOGGED_EVENT, since),
      listEventsOfTypeSince(userId, PLACE_AUTO_STARTED_EVENT, since),
      listEventsOfTypeSince(userId, MOTION_AUTO_UNDONE_EVENT, since),
      listEventsOfTypeSince(userId, MOTION_AUTO_RESUMED_EVENT, since),
      listEventsOfTypeSince(userId, TIMER_AUTO_STOPPED_EVENT, since),
    ]);
    const undoneIds = new Set(undone.map((event) => event.refId).filter((id): id is string => Boolean(id)));
    const resumedIds = new Set(resumed.map((event) => event.refId).filter((id): id is string => Boolean(id)));
    return [...stops, ...logs, ...starts, ...ranLong]
      .filter((event) => !undoneIds.has(event.id))
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .map(toChange)
      .filter((change): change is PhoneChange => change !== null)
      .map((change) => (resumedIds.has(change.id) ? { ...change, resumeAt: null } : change));
  } catch (error) {
    console.error("[motion] changes load failed", error);
    return [];
  }
}

/**
 * Undo one change: a logged drive is removed (and stays answered, so it
 * isn't offered again); a stopped timer is set running again from its
 * original start.
 */
export async function undoPhoneChange(userId: string, changeId: string, now: Date = new Date()): Promise<void> {
  const since = new Date(now.getTime() - 2 * DAY_MS);
  const change = (await loadPhoneChanges(userId, since)).find((candidate) => candidate.id === changeId);
  if (!change) throw new Error("That change was already undone.");
  if (change.kind === "logged" || change.kind === "started") {
    // A start is taken back whole: the timer it began (running or since
    // stopped) is removed.
    await deleteEntry(userId, change.entryId);
  } else {
    // Only while the entry still ends where the phone ended it: once it has
    // been edited or split, setting it running again would be a guess.
    const stoppedEntry = await getTimeEntry(userId, change.entryId);
    if (!stoppedEntry) throw new Error("That timer's entry no longer exists.");
    if (!stoppedEntry.endedAt || Math.abs(stoppedEntry.endedAt.getTime() - change.at.getTime()) > 1000) {
      throw new Error("That entry has changed since. Fix it on the Time page.");
    }
    await resumeEntry(userId, change.entryId);
    if (change.reason === "ran_long") {
      // Undo says "I was still on it": put the notes back and hold off the
      // next automatic stop as a "Keep going" would.
      await updateEntry(userId, change.entryId, { notes: change.notesBefore ?? null });
      await recordEvent({
        userId,
        tool: "time",
        type: OVERRUN_SNOOZED_EVENT,
        refId: change.entryId,
        meta: {
          minutes: UNDO_KEEPS_GOING_MINUTES,
          until: new Date(now.getTime() + UNDO_KEEPS_GOING_MINUTES * 60_000).toISOString(),
          via: "undo",
        },
      });
    }
  }
  await recordEvent({
    userId,
    tool: "location",
    type: MOTION_AUTO_UNDONE_EVENT,
    refId: change.id,
    meta: { kind: change.kind, entryId: change.entryId, label: change.label },
  });
}

/**
 * "Resume" on a timer a walk interrupted: the same timer starts again from
 * the minute the walk ended. Refused while another timer runs.
 */
export async function resumePhoneChange(userId: string, changeId: string, now: Date = new Date()): Promise<void> {
  const since = new Date(now.getTime() - DAY_MS);
  const change = (await loadPhoneChanges(userId, since)).find((candidate) => candidate.id === changeId);
  if (!change?.resumeAt) throw new Error("That timer can't be picked up again from here.");
  if (await getRunningEntry(userId)) throw new Error("Another timer is running. Stop it first.");
  const entry = await getTimeEntry(userId, change.entryId);
  if (!entry) throw new Error("That timer's entry no longer exists.");
  const resumed = await startEntry(userId, {
    label: entry.label,
    category: entry.category,
    doItemId: entry.doItemId,
    habitId: entry.habitId,
    projectId: entry.projectId,
    startedAt: change.resumeAt,
  });
  if (entry.calendarEventId) {
    await setEntryCalendarLink(userId, resumed.id, entry.calendarEventId).catch(() => undefined);
  }
  await recordEvent({
    userId,
    tool: "location",
    type: MOTION_AUTO_RESUMED_EVENT,
    refId: change.id,
    meta: { label: entry.label, entryId: resumed.id, at: change.resumeAt.toISOString() },
  });
}

function startOfYesterday(now: Date) {
  const day = new Date(now);
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day;
}

export type PendingTrip = MotionTrip & {
  /** Entries running across the trip that logging it would take the minutes out of. */
  carves: string[];
};

/** Ended, unanswered, untracked trips since the start of yesterday. Never throws. */
export async function loadPendingTrips(
  userId: string,
  now: Date = new Date(),
  options: { limit?: number } = {},
): Promise<PendingTrip[]> {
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
    return pendingTrips({ trips, entries, answeredIds, now, since, limit: options.limit }).map((trip) => ({
      ...trip,
      carves: [...new Set(broadEntriesOver(trip, entries, now).map((entry) => entry.label))],
    }));
  } catch (error) {
    console.error("[motion] load failed", error);
    return [];
  }
}

const MIN_PIECE_MS = 60_000;

/**
 * Take a trip's minutes out of entries that ran across it without being
 * about it (`broadEntriesOver`): a timer still running stops when the trip
 * began and starts again, as it was, when the trip ended; a finished entry
 * is split around the trip, or trimmed when it only reaches into it. Called
 * on a tap ("Log it"), never by the catch-up.
 */
async function carveTripOut(userId: string, trip: MotionTrip, now: Date): Promise<string[]> {
  const entries = await listEntriesBetween(userId, { from: trip.startsAt, to: trip.endsAt });
  const carved: string[] = [];
  for (const entry of broadEntriesOver(trip, entries, now)) {
    const props = {
      label: entry.label,
      category: entry.category,
      doItemId: entry.doItemId,
      habitId: entry.habitId,
      projectId: entry.projectId,
    };
    const relink = async (id: string) => {
      if (!entry.calendarEventId) return;
      await setEntryCalendarLink(userId, id, entry.calendarEventId).catch(() => undefined);
    };
    if (trip.startsAt.getTime() - entry.startedAt.getTime() < MIN_PIECE_MS) continue;
    if (!entry.endedAt) {
      await stopRunning(userId, trip.startsAt);
      // startEntry only backdates a day; an older walk just ends the timer.
      if (now.getTime() - trip.endsAt.getTime() < DAY_MS) {
        const resumed = await startEntry(userId, { ...props, startedAt: trip.endsAt });
        await relink(resumed.id);
      }
    } else {
      const originalEnd = entry.endedAt;
      await updateEntry(userId, entry.id, { endedAt: trip.startsAt });
      if (originalEnd.getTime() - trip.endsAt.getTime() >= MIN_PIECE_MS) {
        const tail = await createPastEntry(userId, {
          ...props,
          notes: entry.notes,
          startedAt: trip.endsAt,
          endedAt: originalEnd,
        });
        await relink(tail.id);
      }
    }
    carved.push(entry.label);
  }
  return carved;
}

/**
 * Log one trip as a time entry. The id must match a recorded trip. Its
 * minutes come out of any entry that was running across it (`carveTripOut`),
 * so the day never counts the same minutes twice.
 */
export async function confirmMotionTrip(
  userId: string,
  tripId: string,
  now: Date = new Date(),
): Promise<{ entryId: string; title: string }> {
  const trip = (await storedTripsSince(userId, new Date(now.getTime() - 2 * LOOKBACK_MS))).find(
    (candidate) => candidate.id === tripId,
  );
  if (!trip) throw new Error("That trip isn't in your recent phone history any more.");
  const carved = await carveTripOut(userId, trip, now);
  // A planned block this trip is ("Arlo" at about that time) gives it its
  // name and gets the link, so planned versus actual sees it.
  const nearby = await listEntriesBetween(userId, {
    from: new Date(trip.startsAt.getTime() - 2 * 60 * 60 * 1000),
    to: new Date(trip.endsAt.getTime() + 2 * 60 * 60 * 1000),
  });
  const linkedIds = new Set(
    nearby.map((item) => item.calendarEventId).filter((id): id is string => Boolean(id)),
  );
  const block = (await plannedBlocksFor(userId, [trip], linkedIds)).get(trip.id);
  const label = block?.title ?? trip.label;
  const entry = await createPastEntry(userId, {
    label,
    category: block?.category ?? trip.category,
    notes: MOTION_NOTE,
    startedAt: trip.startsAt,
    endedAt: trip.endsAt,
  });
  if (block) {
    await setEntryCalendarLink(userId, entry.id, block.id).catch((error) =>
      console.error("[motion] calendar link failed", error),
    );
  }
  await recordEvent({
    userId,
    tool: "location",
    type: MOTION_TRIP_LOGGED_EVENT,
    refId: trip.id,
    meta: { label, entryId: entry.id, ...(carved.length > 0 ? { carved } : {}) },
  });
  return { entryId: entry.id, title: label };
}

/** "Skip" — remembered so the trip doesn't come back. */
export async function skipMotionTrip(userId: string, tripId: string): Promise<void> {
  await recordEvent({ userId, tool: "location", type: MOTION_TRIP_SKIPPED_EVENT, refId: tripId });
}
