// Apple Health from the iPhone app → habits, sleep and one-tap time entries.
// Composes the habits, rhythms, time and events services only (no prisma
// here). Pure rules: src/lib/health-sync.ts. Feeds the same "Did these
// happen?" card as calendar events and place visits.
//
// Workout and mindful blocks aren't stored in a table of their own: each
// sync that finds new ones records one `health.synced` event listing them,
// and the card reads them back from the event log.

import "server-only";
import {
  asleepMinutesFor,
  healthBlocks,
  healthDays,
  healthTotals,
  pendingHealthBlocks,
  readHealthTotalsMeta,
  shouldRecordTotals,
  sleepNights,
  totalsForDay,
  type AppHealthSync,
  type HealthBlock,
  type HealthBlockKind,
} from "@/lib/health-sync";
import { dayKey } from "@/lib/reflect";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { applyHealthDay } from "@/lib/services/habits";
import { listSleepSessions, logRhythmSession } from "@/lib/services/rhythms";
import { createPastEntry, listEntriesBetween } from "@/lib/services/time";

export const HEALTH_SYNCED_EVENT = "health.synced";
export const HEALTH_BLOCK_LOGGED_EVENT = "health.block_logged";
export const HEALTH_BLOCK_SKIPPED_EVENT = "health.block_skipped";
/** Day totals + nights from a sync; also the "phone last synced" marker. */
export const HEALTH_TOTALS_EVENT = "health.totals_synced";

const FROM_HEALTH_NOTE = "From Apple Health";
/** How far back the app sends samples, and how long blocks stay on offer. */
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;

type StoredBlock = { id: string; kind: HealthBlockKind; label: string; category: string; start: string; end: string };

function toStored(block: HealthBlock): StoredBlock {
  return {
    id: block.id,
    kind: block.kind,
    label: block.label,
    category: block.category,
    start: block.startsAt.toISOString(),
    end: block.endsAt.toISOString(),
  };
}

function fromStored(value: unknown): HealthBlock | null {
  if (!value || typeof value !== "object") return null;
  const block = value as Partial<StoredBlock>;
  if (!block.id || !block.label || !block.start || !block.end) return null;
  const startsAt = new Date(block.start);
  const endsAt = new Date(block.end);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return null;
  return {
    id: block.id,
    kind: block.kind === "mindful" ? "mindful" : "workout",
    label: block.label,
    category: block.category ?? "exercise",
    startsAt,
    endsAt,
    minutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60000),
  };
}

/** Every block recorded by syncs since `since`, deduped by id. */
async function storedBlocksSince(userId: string, since: Date): Promise<HealthBlock[]> {
  const events = await listEventsOfTypeSince(userId, HEALTH_SYNCED_EVENT, since);
  const byId = new Map<string, HealthBlock>();
  for (const event of events) {
    const meta = event.meta as { blocks?: unknown[] } | null;
    for (const raw of meta?.blocks ?? []) {
      const block = fromStored(raw);
      if (block) byId.set(block.id, block);
    }
  }
  return [...byId.values()];
}

export type HealthSyncResult = {
  habits: Array<{ habit: string; quantity: number }>;
  sleepLogged: number;
  newBlocks: number;
};

/** Apply one sync from the app. Safe to repeat: every step is idempotent. */
export async function applyAppHealthSync(
  userId: string,
  input: AppHealthSync,
  now: Date = new Date(),
): Promise<HealthSyncResult> {
  const today = dayKey(now);
  const habits: HealthSyncResult["habits"] = [];
  for (const [date, day] of healthDays(input, dayKey)) {
    if (date > today) continue;
    habits.push(...(await applyHealthDay(userId, date, day, now)));
  }

  // The night's sleep becomes a sleep session, unless one already covers it
  // ("Going to bed" on the hub, a manual log, or an earlier sync).
  let sleepLogged = 0;
  const recentMs = now.getTime() - LOOKBACK_MS;
  for (const night of sleepNights(input.sleep)) {
    if (night.end.getTime() < recentMs || night.end > now) continue;
    const existing = await listSleepSessions(userId, { from: night.start, to: night.end });
    if (existing.length > 0) continue;
    await logRhythmSession(userId, "sleep", night.start, night.end, FROM_HEALTH_NOTE);
    sleepLogged += 1;
  }

  const since = new Date(recentMs - 24 * 60 * 60 * 1000);
  const known = new Set((await storedBlocksSince(userId, since)).map((block) => block.id));
  const fresh = healthBlocks(input).filter(
    (block) => !known.has(block.id) && block.endsAt <= now && block.endsAt.getTime() >= recentMs,
  );
  if (fresh.length > 0) {
    await recordEvent({
      userId,
      tool: "health",
      type: HEALTH_SYNCED_EVENT,
      meta: { blocks: fresh.slice(0, 40).map(toStored) },
    });
  }
  await recordTotals(userId, input, now);
  return { habits, sleepLogged, newBlocks: fresh.length };
}

/** Keep what the phone sent readable later (see health-sync.ts). Never throws. */
async function recordTotals(userId: string, input: AppHealthSync, now: Date): Promise<void> {
  try {
    const next = healthTotals(input);
    const latest = await findLatestEvent(userId, HEALTH_TOTALS_EVENT);
    const last = latest ? { at: latest.at, meta: readHealthTotalsMeta(latest.meta) } : null;
    if (!shouldRecordTotals({ last, next, now })) return;
    await recordEvent({
      userId,
      tool: "health",
      type: HEALTH_TOTALS_EVENT,
      meta: { days: next.days.slice(-7), nights: next.nights.slice(-4) },
    });
  } catch (error) {
    console.error("[health] totals not recorded", error);
  }
}

export type HealthDayRead = {
  date: string;
  /** When the phone last sent Apple Health data, or null if it never has. */
  lastSyncAt: string | null;
  /** The sleep that ended on this day (the longest, when there are several). */
  sleep: {
    bedAt: string;
    wakeAt: string;
    inBedMinutes: number;
    /** Minutes asleep as Apple Health scored them; null for a hand-logged sleep. */
    asleepMinutes: number | null;
    source: "apple_health" | "logged";
  } | null;
  steps: number | null;
  exerciseMinutes: number | null;
  /** Workouts and mindful sessions that ended on this day. */
  sessions: Array<{
    id: string;
    kind: HealthBlockKind;
    label: string;
    startsAt: string;
    endsAt: string;
    minutes: number;
    /** logged = already a time entry; skipped = dismissed; offered = waiting in "Did these happen?". */
    status: "logged" | "skipped" | "offered";
  }>;
};

/** One local day of Apple Health as the app knows it. Read only; for agents and the snapshot. */
export async function loadHealthDay(userId: string, date: string): Promise<HealthDayRead> {
  const dayStart = new Date(`${date}T00:00:00`);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const lookback = new Date(dayStart.getTime() - LOOKBACK_MS);

  const [totalsEvents, latestTotals, latestBlocks, sleeps, blocks, logged, skipped] =
    await Promise.all([
      listEventsOfTypeSince(userId, HEALTH_TOTALS_EVENT, dayStart, { limit: 60 }),
      findLatestEvent(userId, HEALTH_TOTALS_EVENT),
      findLatestEvent(userId, HEALTH_SYNCED_EVENT),
      listSleepSessions(userId, { from: lookback, to: dayEnd }),
      storedBlocksSince(userId, lookback),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, lookback),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_SKIPPED_EVENT, lookback),
    ]);
  const totals = totalsEvents.map((event) => ({ at: event.at, meta: readHealthTotalsMeta(event.meta) }));

  const night = sleeps
    .filter((sleep) => sleep.endedAt && sleep.endedAt >= dayStart && sleep.endedAt < dayEnd)
    .sort((a, b) => (b.durationMinutes ?? 0) - (a.durationMinutes ?? 0))[0];
  const asleepMinutes = night?.endedAt ? asleepMinutesFor(totals, night.endedAt) : null;

  const loggedIds = new Set(logged.map((event) => event.refId));
  const skippedIds = new Set(skipped.map((event) => event.refId));
  const lastSync = [latestTotals?.at, latestBlocks?.at]
    .filter((at): at is Date => Boolean(at))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const day = totalsForDay(totals, date);

  return {
    date,
    lastSyncAt: lastSync ? lastSync.toISOString() : null,
    sleep:
      night && night.endedAt
        ? {
            bedAt: night.startedAt.toISOString(),
            wakeAt: night.endedAt.toISOString(),
            inBedMinutes: Math.round((night.endedAt.getTime() - night.startedAt.getTime()) / 60000),
            asleepMinutes,
            source: asleepMinutes === null ? "logged" : "apple_health",
          }
        : null,
    steps: day?.steps ?? null,
    exerciseMinutes: day?.exerciseMinutes ?? null,
    sessions: blocks
      .filter((block) => block.endsAt >= dayStart && block.endsAt < dayEnd)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((block) => ({
        id: block.id,
        kind: block.kind,
        label: block.label,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
        minutes: block.minutes,
        status: loggedIds.has(block.id) ? "logged" : skippedIds.has(block.id) ? "skipped" : "offered",
      })),
  };
}

function startOfYesterday(now: Date) {
  const day = new Date(now);
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Ended, unanswered, untracked Health blocks since the start of yesterday. Never throws. */
export async function loadPendingHealthBlocks(
  userId: string,
  now: Date = new Date(),
  options: { limit?: number } = {},
): Promise<HealthBlock[]> {
  const since = startOfYesterday(now);
  try {
    const blocks = await storedBlocksSince(userId, new Date(since.getTime() - LOOKBACK_MS));
    if (blocks.length === 0) return [];
    const [entries, logged, skipped] = await Promise.all([
      listEntriesBetween(userId, { from: since, to: now }),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, since),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_SKIPPED_EVENT, since),
    ]);
    const answeredIds = new Set(
      [...logged, ...skipped].map((event) => event.refId).filter((id): id is string => Boolean(id)),
    );
    return pendingHealthBlocks({ blocks, entries, answeredIds, now, since, limit: options.limit });
  } catch (error) {
    console.error("[health] load failed", error);
    return [];
  }
}

/** Log one Health block as a time entry. The id must match a recorded block. */
export async function confirmHealthBlock(
  userId: string,
  blockId: string,
  now: Date = new Date(),
): Promise<{ entryId: string; title: string }> {
  const since = new Date(now.getTime() - 2 * LOOKBACK_MS);
  const block = (await storedBlocksSince(userId, since)).find((candidate) => candidate.id === blockId);
  if (!block) throw new Error("That Apple Health session isn't in your recent syncs any more.");
  const entry = await createPastEntry(userId, {
    label: block.label,
    category: block.category,
    notes: FROM_HEALTH_NOTE,
    startedAt: block.startsAt,
    endedAt: block.endsAt,
  });
  await recordEvent({
    userId,
    tool: "health",
    type: HEALTH_BLOCK_LOGGED_EVENT,
    refId: block.id,
    meta: { label: block.label, entryId: entry.id },
  });
  return { entryId: entry.id, title: block.label };
}

/** "Skip" — remembered so the block doesn't come back. */
export async function skipHealthBlock(userId: string, blockId: string): Promise<void> {
  await recordEvent({ userId, tool: "health", type: HEALTH_BLOCK_SKIPPED_EVENT, refId: blockId });
}
