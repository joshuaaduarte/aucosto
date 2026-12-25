// The day recap: the phone's stops, named and turned into time entries with
// a tap. Composes the stops, places, time, calendar and finance services (no
// prisma here). Pure rules: src/lib/day-stops.ts. Page: /app/day.

import "server-only";
import { isHomePlace } from "@/lib/location-visits";
import {
  autoLogDays,
  buildDay,
  freeSpan,
  guessStop,
  isAutoLoggable,
  stayStopIds,
  stopActivity,
  stopDayKey,
  stopsInWindow,
  summarizeDay,
  tidyStops,
  worthSaving,
  type DayStop,
  type DaySummary,
  type StopEvent,
  type StopMemory,
  type StopPurchase,
  type TidyStop,
} from "@/lib/day-stops";
import { confirmCalendarEvent } from "@/lib/event-confirmations";
import { MOTION_NOTE } from "@/lib/motion-trips";
import { backingCalendarItemId, listCalendarItems } from "@/lib/services/calendar";
import { listTransactions } from "@/lib/services/finance";
import { listSavedPlaces, savePlace } from "@/lib/services/places";
import {
  KEEP_DAYS,
  declineSavingStop,
  listStops,
  markAutoLogDay,
  readAutoLogDay,
  readStopHistory,
  recordStopConfirmed,
  recordStopSkipped,
  recordStopUndone,
} from "@/lib/services/stops";
import { createPastEntry, deleteEntry, listEntriesBetween } from "@/lib/services/time";

const DAY_MS = 24 * 60 * 60 * 1000;

export type RecapScope = {
  userId: string;
  /** Card charges help name a stop. Null when money is hidden. */
  financeUserId: string | null;
};

export type DayRecap = {
  from: Date;
  to: Date;
  stops: DayStop[];
  summary: DaySummary;
  /** Places you keep confirming that aren't on the map yet. */
  save: Array<StopMemory & { visits: number }>;
  /** The phone has ever sent a stop (else the page explains how to start). */
  hasAny: boolean;
  /** Home's pin, for the little maps on each stop (owner-only pages; never sent to agents). */
  home: { latitude: number; longitude: number } | null;
};

export function dayBounds(day: Date): { from: Date; to: Date } {
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  return { from, to: new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1) };
}

/** Everything about the stops of one local day. Throws only on a failed time read. */
export async function loadDayRecap(scope: RecapScope, day: Date, now: Date = new Date()): Promise<DayRecap> {
  const { userId } = scope;
  const { from, to } = dayBounds(day);
  const raw = await listStops(userId, new Date(now.getTime() - (KEEP_DAYS + 1) * DAY_MS));
  if (raw.length === 0) {
    return { from, to, stops: [], summary: { places: 0, outMinutes: 0, miles: 0, asks: 0, sure: 0 }, save: [], hasAny: false, home: null };
  }
  const all = tidyStops(raw, now);
  const tidy = stopsInWindow(all, from, to, now);
  const start = new Date(Math.min(from.getTime(), ...tidy.map((stop) => stop.arrivedAt.getTime())));
  const [places, history, entries, events, purchases] = await Promise.all([
    listSavedPlaces(userId),
    readStopHistory(userId),
    listEntriesBetween(userId, { from: start, to: new Date(to.getTime() + 12 * 60 * 60 * 1000) }),
    loadEvents(userId, start, to),
    loadPurchases(scope.financeUserId, from),
  ]);
  // Where you're sleeping can only show in the nights around this day.
  const around = all.filter(
    (stop) => stop.arrivedAt.getTime() < to.getTime() + 2 * DAY_MS && (stop.endsAt ?? now).getTime() > from.getTime() - 2 * DAY_MS,
  );
  // Don't let a stop's own answer argue for itself.
  const guesses = new Map(
    around.map((stop) => [stop.id, guessStop(stop, { places, memory: history.memory, purchases, events, now })]),
  );
  const stays = stayStopIds(around, guesses, now);
  const stops = buildDay({ stops: tidy, guesses, answers: history.answers, entries, stays, now });
  return {
    from,
    to,
    stops,
    summary: summarizeDay(stops, from, to, now),
    save: worthSaving(history.memory, places, history.declined),
    hasAny: true,
    home: (() => {
      const place = places.find((item) => isHomePlace(item.name));
      return place ? { latitude: place.latitude, longitude: place.longitude } : null;
    })(),
  };
}

async function loadEvents(userId: string, from: Date, to: Date): Promise<StopEvent[]> {
  try {
    const items = await listCalendarItems(userId, { from, to });
    return items
      .filter((item) => !item.allDay && item.status !== "cancelled" && item.sourceTool !== "rhythm")
      .map((item) => ({ id: item.id, title: item.title, location: item.location ?? null, startsAt: item.startsAt, endsAt: item.endsAt }));
  } catch (error) {
    console.error("[recap] calendar read failed", error);
    return [];
  }
}

async function loadPurchases(financeUserId: string | null, from: Date): Promise<StopPurchase[]> {
  if (!financeUserId) return [];
  try {
    const rows = await listTransactions(financeUserId, { since: new Date(from.getTime() - DAY_MS), limit: 500 });
    return rows.filter((row) => row.amount < 0).map((row) => ({ description: row.description, date: row.date }));
  } catch (error) {
    console.error("[recap] purchases read failed", error);
    return [];
  }
}

async function findStop(scope: RecapScope, id: string, now: Date): Promise<{ stop: DayStop; recap: DayRecap }> {
  const raw = tidyStops(await listStops(scope.userId, new Date(now.getTime() - (KEEP_DAYS + 1) * DAY_MS)), now);
  const found: TidyStop | undefined = raw.find((item) => item.id === id);
  if (!found) throw new Error("That stop isn't in your recent history any more.");
  const recap = await loadDayRecap(scope, found.arrivedAt, now);
  const stop = recap.stops.find((item) => item.id === id);
  if (!stop) throw new Error("That stop isn't in your recent history any more.");
  return { stop, recap };
}

/**
 * "Yes" (no `name`), one of the other names, or a name you typed. Logs the
 * part of the stop no entry covers yet and remembers the answer for the spot.
 */
export async function confirmStop(
  scope: RecapScope,
  id: string,
  pick: { name?: string } = {},
  now: Date = new Date(),
): Promise<{ label: string; entryId: string | null }> {
  const { userId } = scope;
  const { stop } = await findStop(scope, id, now);
  if (stop.status === "logged") return { label: stop.as ?? stop.title, entryId: null };
  if (!stop.endsAt) throw new Error("You're still there. It can be logged once you leave.");
  return logStop(userId, stop, pick.name?.trim().slice(0, 60) || null, now);
}

async function logStop(userId: string, stop: DayStop, typed: string | null, now: Date, options: { auto?: boolean } = {}) {
  const own = typed && stop.guess.name?.toLowerCase() !== typed.toLowerCase();
  const option = own ? stop.guess.options.find((item) => item.name.toLowerCase() === typed.toLowerCase()) : null;
  // Your own words are logged as you typed them; the rules only pick a category.
  const activity = own
    ? (option?.activity ?? { ...stopActivity(typed, null, stop.arrivedAt, stop.minutes), label: typed })
    : stop.guess.activity;
  const name = own ? (option?.name ?? typed) : (stop.guess.name ?? activity?.label);
  if (!activity || !name) throw new Error("Say what this was first.");
  // "That was Home": remembered for this spot so it stops asking, no time logged.
  if (isHomePlace(name)) {
    await recordStopConfirmed(userId, stop, { name, label: "Home", category: null, entryId: null });
    return { label: "Home", entryId: null };
  }

  const entries = await listEntriesBetween(userId, { from: stop.arrivedAt, to: stop.endsAt! });
  const free = freeSpan(stop, entries, now);
  let entryId: string | null = null;
  let label = activity.label;
  let category = activity.category;
  if (free) {
    const eventId = own ? null : stop.guess.eventId;
    const taken = eventId && entries.some((entry) => entry.calendarEventId === backingCalendarItemId(eventId));
    const viaPlan =
      eventId && !taken
        ? await confirmCalendarEvent(userId, eventId, now, { startedAt: free.start, endedAt: free.end }).catch(() => null)
        : null;
    if (viaPlan) {
      entryId = viaPlan.entryId;
      label = viaPlan.title;
    } else {
      const entry = await createPastEntry(userId, {
        label,
        category,
        notes: MOTION_NOTE,
        startedAt: free.start,
        endedAt: free.end,
      });
      entryId = entry.id;
      category = entry.category;
    }
  }
  await recordStopConfirmed(userId, stop, {
    name,
    label,
    category,
    entryId,
    ...(options.auto && stop.guess.confidence !== "sure" ? { unsure: true } : {}),
    ...(options.auto && free ? { auto: { start: free.start.toISOString(), end: free.end.toISOString() } } : {}),
  });
  return { label, entryId };
}

/** Every stop Aucosto is fairly sure about, in one tap. */
export async function confirmSureStops(scope: RecapScope, day: Date, now: Date = new Date()): Promise<string[]> {
  const recap = await loadDayRecap(scope, day, now);
  const logged: string[] = [];
  for (const stop of recap.stops) {
    if (stop.status !== "ask" || stop.guess.confidence === "ask" || !stop.guess.activity) continue;
    await logStop(scope.userId, stop, null, now);
    logged.push(stop.id);
  }
  return logged;
}

/**
 * Stops that log themselves: on finished days nobody went through, every
 * stop Aucosto is sure or fairly sure about is logged as an estimate ("Filled in for you"
 * lists each with Undo). One marker read when there is nothing to do.
 * Never throws; returns how many stops were logged.
 */
export async function autoLogSureStops(scope: RecapScope, now: Date = new Date()): Promise<number> {
  try {
    const days = autoLogDays(await readAutoLogDay(scope.userId), now);
    if (days.length === 0) return 0;
    let logged = 0;
    for (const day of days) {
      const recap = await loadDayRecap(scope, day, now);
      for (const stop of recap.stops) {
        // A stop that began the day before belongs to that day's pass.
        if (!isAutoLoggable(stop) || stop.arrivedAt < recap.from) continue;
        try {
          await logStop(scope.userId, stop, null, now, { auto: true });
          logged += 1;
        } catch (error) {
          console.error("[recap] automatic stop log failed", { stop: stop.id }, error);
        }
      }
    }
    await markAutoLogDay(scope.userId, stopDayKey(days[days.length - 1]!), logged);
    return logged;
  } catch (error) {
    console.error("[recap] automatic stop log failed", error);
    return 0;
  }
}

export async function skipStop(userId: string, id: string): Promise<void> {
  await recordStopSkipped(userId, id);
}

/** Undo a yes (its time entry goes too) or a skip. */
export async function undoStop(userId: string, id: string): Promise<void> {
  const answer = (await readStopHistory(userId)).answers.get(id);
  if (!answer) return;
  if (answer.kind === "confirmed" && answer.entryId) {
    await deleteEntry(userId, answer.entryId).catch((error) => console.error("[recap] entry already gone", error));
  }
  await recordStopUndone(userId, id);
}

/** "Save it" on a place you keep going to: on the map, not watched. */
export async function saveStopPlace(userId: string, name: string): Promise<void> {
  const [history, places] = await Promise.all([readStopHistory(userId), listSavedPlaces(userId)]);
  const spot = worthSaving(history.memory, places, new Set()).find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
  if (!spot) throw new Error("That place is already saved.");
  await savePlace(userId, { name: spot.name, latitude: spot.latitude, longitude: spot.longitude, watch: false });
}

export async function declineStopPlace(userId: string, name: string): Promise<void> {
  await declineSavingStop(userId, name);
}

/** "Your day: 4 stops, 2 to check." for the evening nudge. Never throws. */
export async function recapNudgeLine(userId: string, now: Date): Promise<string | null> {
  try {
    const { summary } = await loadDayRecap({ userId, financeUserId: null }, now, now);
    if (summary.asks === 0) return null;
    return `Your day: ${summary.places} ${summary.places === 1 ? "stop" : "stops"}, ${summary.asks} to check.`;
  } catch (error) {
    console.error("[recap] nudge failed", error);
    return null;
  }
}
