// Rest days for the app-wide streak and habit streaks. A rest day is one
// "streak.rest_days_set" event (meta = { days, rest }), so this service only
// reads and writes the event log — no table. The streak math itself is pure,
// in src/lib/app-streak.ts and src/lib/habits.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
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
    const events = await listEventsOfTypeSince(userId, REST_DAYS_EVENT, from, { limit: 500 });
    return restDaysFromEvents(events);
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
