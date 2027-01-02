// Rest days for the app-wide streak and habit streaks. A rest day is one
// "streak.rest_days_set" event (meta = { days, rest }), so this service only
// reads and writes the event log — no table. The streak math itself is pure,
// in src/lib/app-streak.ts and src/lib/habits.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listTripDays } from "@/lib/services/trips";
import { randomUUID } from "node:crypto";
import { REST_DAYS_EVENT, REST_DAYS_MAX_AHEAD, restDaysFromEvents } from "@/lib/app-streak";
import {
  CHALLENGE_STARTED_EVENT,
  CHALLENGE_STOPPED_EVENT,
  challengesFromEvents,
  currentChallenge,
  newChallenge,
  type Challenge,
  type ChallengeKind,
} from "@/lib/game";
import type { Prisma } from "@/generated/prisma/client";
import {
  LOW_DAY_SET_EVENT,
  LOW_DAY_STEP_EVENT,
  REST_MENU_SET_EVENT,
  cleanRestMenu,
  declinedLowDay,
  isDayKey,
  isLowDayStep,
  lowDayStateFor,
  restMenuFrom,
  type LowDayState,
} from "@/lib/low-day";

/**
 * Rest days on or after `since`. Rest days are set at most
 * REST_DAYS_MAX_AHEAD days early, so events are read from that far before.
 * Empty on failure: rest days only ever soften a streak.
 */
export async function listRestDays(userId: string, since: Date): Promise<Set<string>> {
  requireCan(userId, "streak", "read");
  try {
    const from = new Date(since);
    from.setDate(from.getDate() - REST_DAYS_MAX_AHEAD - 1);
    const [events, away] = await Promise.all([
      listEventsOfTypeSince(userId, REST_DAYS_EVENT, from, { limit: 500 }),
      listTripDays(userId),
    ]);
    return restDaysFromEvents(events, away);
  } catch (error) {
    console.error("listRestDays failed", error);
    return new Set();
  }
}

/** Turn rest days on or off. Callers validate the range (restDayRange). */
export async function setRestDays(userId: string, days: string[], rest: boolean): Promise<void> {
  requireCan(userId, "streak", "write");
  if (days.length === 0) return;
  await recordEvent({
    userId,
    tool: "streak",
    type: REST_DAYS_EVENT,
    refId: days[0],
    meta: { days, rest },
  });
}

// ── 7-day challenges (event log only, like rest days) ──────────────────────

/** Challenges started in the last `days` days (start + stop events). */
export async function listChallenges(userId: string, now: Date, days = 60): Promise<Challenge[]> {
  requireCan(userId, "streak", "read");
  try {
    const from = new Date(now.getTime() - days * 86_400_000);
    const [started, stopped] = await Promise.all([
      listEventsOfTypeSince(userId, CHALLENGE_STARTED_EVENT, from, { limit: 200 }),
      listEventsOfTypeSince(userId, CHALLENGE_STOPPED_EVENT, from, { limit: 200 }),
    ]);
    return challengesFromEvents([
      ...started.map((e) => ({ ...e, type: CHALLENGE_STARTED_EVENT })),
      ...stopped.map((e) => ({ ...e, type: CHALLENGE_STOPPED_EVENT })),
    ]);
  } catch (error) {
    console.error("listChallenges failed", error);
    return [];
  }
}

/**
 * Start a challenge today. One runs at a time: a running one is stopped
 * first (a new pick replaces it; nothing is marked as failed).
 */
export async function startChallenge(
  userId: string,
  input: { kind: ChallengeKind; habitId?: string | null; title: string; target: number },
  now: Date = new Date(),
): Promise<Challenge> {
  requireCan(userId, "streak", "write");
  const built = newChallenge({ ...input, id: randomUUID(), now });
  if (!built.ok) throw new Error(built.error);
  const running = currentChallenge(await listChallenges(userId, now), now);
  if (running) await stopChallenge(userId, running.id);
  await recordEvent({
    userId,
    tool: "streak",
    type: CHALLENGE_STARTED_EVENT,
    refId: String(built.meta.id),
    meta: built.meta as Prisma.InputJsonValue,
  });
  const [challenge] = challengesFromEvents([
    { type: CHALLENGE_STARTED_EVENT, at: now, meta: built.meta },
  ]);
  return challenge!;
}

export async function stopChallenge(userId: string, id: string): Promise<void> {
  requireCan(userId, "streak", "write");
  await recordEvent({
    userId,
    tool: "streak",
    type: CHALLENGE_STOPPED_EVENT,
    refId: id,
    meta: { id },
  });
}

// ── Low days and the rest menu (event log only, see src/lib/low-day.ts) ────

export type LowDayView = {
  state: LowDayState;
  declinedToday: boolean;
  restMenu: string[];
};

/**
 * Today's low-day state plus the rest menu. Empty-safe: on failure it reads
 * as an ordinary full day with the default menu.
 */
export async function getLowDay(userId: string, day: string, now: Date = new Date()): Promise<LowDayView> {
  requireCan(userId, "streak", "read");
  try {
    const since = new Date(now.getTime() - 2 * 86_400_000);
    const [setEvents, stepEvents, menuEvents] = await Promise.all([
      listEventsOfTypeSince(userId, LOW_DAY_SET_EVENT, since, { limit: 100 }),
      listEventsOfTypeSince(userId, LOW_DAY_STEP_EVENT, since, { limit: 200 }),
      listEventsOfTypeSince(userId, REST_MENU_SET_EVENT, new Date(0), { limit: 1 }),
    ]);
    return {
      state: lowDayStateFor(day, setEvents, stepEvents),
      declinedToday: declinedLowDay(day, setEvents),
      restMenu: restMenuFrom(menuEvents),
    };
  } catch (error) {
    console.error("getLowDay failed", error);
    return {
      state: { on: false, done: new Set(), complete: false },
      declinedToday: false,
      restMenu: restMenuFrom([]),
    };
  }
}

/** Low days since `since` whose whole list was finished. Empty on failure. */
export async function listFinishedLowDays(userId: string, since: Date): Promise<Set<string>> {
  requireCan(userId, "streak", "read");
  try {
    const [setEvents, stepEvents] = await Promise.all([
      listEventsOfTypeSince(userId, LOW_DAY_SET_EVENT, since, { limit: 500 }),
      listEventsOfTypeSince(userId, LOW_DAY_STEP_EVENT, since, { limit: 2000 }),
    ]);
    const days = new Set(setEvents.flatMap((event) => (event.refId ? [event.refId] : [])));
    return new Set(
      [...days].filter((day) => {
        const state = lowDayStateFor(day, setEvents, stepEvents);
        return state.on && state.complete;
      }),
    );
  } catch (error) {
    console.error("listFinishedLowDays failed", error);
    return new Set();
  }
}

/** Switch a day to a low day, or back to a full day. */
export async function setLowDay(userId: string, day: string, on: boolean): Promise<void> {
  requireCan(userId, "streak", "write");
  if (!isDayKey(day)) throw new Error("Bad day.");
  await recordEvent({ userId, tool: "streak", type: LOW_DAY_SET_EVENT, refId: day, meta: { day, on } });
}

/** Tick or untick one low-day step. */
export async function setLowDayStep(userId: string, day: string, step: string, done: boolean): Promise<void> {
  requireCan(userId, "streak", "write");
  if (!isDayKey(day) || !isLowDayStep(step)) throw new Error("Unknown step.");
  await recordEvent({ userId, tool: "streak", type: LOW_DAY_STEP_EVENT, refId: day, meta: { day, step, done } });
}

/** Save the rest menu (cleaned; an empty list restores the defaults). */
export async function setRestMenu(userId: string, items: string[]): Promise<string[]> {
  requireCan(userId, "streak", "write");
  const cleaned = cleanRestMenu(items);
  await recordEvent({ userId, tool: "streak", type: REST_MENU_SET_EVENT, meta: { items: cleaned } });
  return cleaned.length > 0 ? cleaned : restMenuFrom([]);
}
