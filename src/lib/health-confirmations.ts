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
  stagesFor,
  totalsForDay,
  type AppHealthSync,
  type HealthBlock,
  type HealthBlockKind,
} from "@/lib/health-sync";
import { believableNight, estimateSleep } from "@/lib/device-activity";
import { loadFoodLog } from "@/lib/meal-log";
import type { MealKind } from "@/lib/meals";
import { dayKey } from "@/lib/reflect";
import { getDeviceActivitySince } from "@/lib/services/device-activity";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { applyHealthDay } from "@/lib/services/habits";
import { listSleepSessions, logRhythmSession } from "@/lib/services/rhythms";
import { createPastEntry, listEntriesBetween } from "@/lib/services/time";

export const HEALTH_SYNCED_EVENT = "health.synced";
export const HEALTH_BLOCK_LOGGED_EVENT = "health.block_logged";
export const HEALTH_BLOCK_SKIPPED_EVENT = "health.block_skipped";
/** Day totals + nights from a sync; also the "phone last synced" marker. */
export const HEALTH_TOTALS_EVENT = "health.totals_synced";
/** A weight typed on the Health page: meta { kg }. */
export const HEALTH_WEIGHT_LOGGED_EVENT = "health.weight_logged";

/** Weight logs from events, newest first, tolerant of bad meta. */
export function readWeightLogs(events: Array<{ at: Date; meta: unknown }>): Array<{ at: Date; kg: number }> {
  const logs: Array<{ at: Date; kg: number }> = [];
  for (const event of events) {
    const kg = (event.meta as { kg?: unknown } | null)?.kg;
    if (typeof kg === "number" && Number.isFinite(kg) && kg > 0) logs.push({ at: event.at, kg });
  }
  return logs.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Log a weight by hand (kg). One event; the Health page and agents read it back. */
export async function logWeight(userId: string, kg: number, at: Date = new Date()): Promise<void> {
  if (!Number.isFinite(kg) || kg < 20 || kg > 400) throw new Error("That weight doesn't look right.");
  await recordEvent({
    userId,
    tool: "health",
    type: HEALTH_WEIGHT_LOGGED_EVENT,
    meta: { kg: Math.round(kg * 100) / 100, at: at.toISOString() },
  });
}

const FROM_HEALTH_NOTE = "From Apple Health";
/** How far back the app sends samples, and how long blocks stay on offer. */
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
/**
 * The Health page's first fill sends 30 days. Workouts that old are kept for
 * the page (never offered as time), and habits only take the recent days so
 * a fill never rewrites old habit history.
 */
const HISTORY_MS = 40 * 24 * 60 * 60 * 1000;

type StoredBlock = {
  id: string;
  kind: HealthBlockKind;
  label: string;
  category: string;
  start: string;
  end: string;
  energyKcal?: number;
  distanceMeters?: number;
};

function toStored(block: HealthBlock): StoredBlock {
  const stored: StoredBlock = {
    id: block.id,
    kind: block.kind,
    label: block.label,
    category: block.category,
    start: block.startsAt.toISOString(),
    end: block.endsAt.toISOString(),
  };
  if (block.energyKcal) stored.energyKcal = block.energyKcal;
  if (block.distanceMeters) stored.distanceMeters = block.distanceMeters;
  return stored;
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
    energyKcal: typeof block.energyKcal === "number" ? block.energyKcal : null,
    distanceMeters: typeof block.distanceMeters === "number" ? block.distanceMeters : null,
  };
}

/** Every block recorded by syncs since `since`, deduped by id. */
export async function storedBlocksSince(userId: string, since: Date): Promise<HealthBlock[]> {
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
  const habitsFrom = dayKey(new Date(now.getTime() - LOOKBACK_MS));
  for (const [date, day] of healthDays(input, dayKey)) {
    if (date > today || date < habitsFrom) continue;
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

  const since = new Date(now.getTime() - HISTORY_MS);
  const known = new Set((await storedBlocksSince(userId, since)).map((block) => block.id));
  const fresh = healthBlocks(input).filter(
    (block) => !known.has(block.id) && block.endsAt <= now && block.endsAt.getTime() >= since.getTime(),
  );
  if (fresh.length > 0) {
    await recordEvent({
      userId,
      tool: "health",
      type: HEALTH_SYNCED_EVENT,
      meta: { blocks: fresh.slice(-100).map(toStored) },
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
      meta: { days: next.days.slice(-40), nights: next.nights.slice(-40) },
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
    /** Deep / REM / core minutes when the source labels stages (Oura does). */
    stages: { deep: number; rem: number; core: number } | null;
    /** phone_estimate = nobody reported the night; read from the phone going quiet. */
    source: "apple_health" | "logged" | "phone_estimate";
  } | null;
  steps: number | null;
  exerciseMinutes: number | null;
  /** Active kilocalories (Oura or the iPhone); null until allowed on the Health page. */
  activeCalories: number | null;
  /** Resting (basal) kilocalories. */
  restingCalories: number | null;
  /** Walking + running distance in meters. */
  distanceMeters: number | null;
  flights: number | null;
  restingHeartRate: number | null;
  respiratoryRate: number | null;
  /** Heart rate variability (SDNN, ms) — Apple Watch only; Oura doesn't share it. */
  hrvMs: number | null;
  /** Newest weight that day (a hand log on the Health page wins), kilograms. */
  weightKg: number | null;
  /** Eaten calories and water, only when a food app writes them to Apple Health. */
  foodCalories: number | null;
  waterMl: number | null;
  /** Meals that day: logged ones, plus eating time entries (source "time"). Tags are null when unknown. */
  meals: Array<{
    id: string;
    at: string;
    meal: MealKind;
    text: string | null;
    protein: boolean | null;
    vegOrFruit: boolean | null;
    ateOut: boolean | null;
    source: "logged" | "time";
  }>;
  /** Glasses and cups tapped that day. */
  drinks: { water: number; coffee: number; lastCoffeeAt: string | null };
  /** Workouts and mindful sessions that ended on this day. */
  sessions: Array<{
    id: string;
    kind: HealthBlockKind;
    label: string;
    startsAt: string;
    endsAt: string;
    minutes: number;
    energyKcal: number | null;
    distanceMeters: number | null;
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

  const [totalsEvents, latestTotals, latestBlocks, sleeps, blocks, logged, skipped, weightLogs, food, activity] =
    await Promise.all([
      listEventsOfTypeSince(userId, HEALTH_TOTALS_EVENT, dayStart, { limit: 1500 }),
      findLatestEvent(userId, HEALTH_TOTALS_EVENT),
      findLatestEvent(userId, HEALTH_SYNCED_EVENT),
      listSleepSessions(userId, { from: lookback, to: dayEnd }),
      storedBlocksSince(userId, lookback),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, lookback),
      listEventsOfTypeSince(userId, HEALTH_BLOCK_SKIPPED_EVENT, lookback),
      listEventsOfTypeSince(userId, HEALTH_WEIGHT_LOGGED_EVENT, dayStart, { limit: 400 }),
      loadFoodLog(userId, dayStart, dayEnd),
      getDeviceActivitySince(userId, new Date(dayStart.getTime() - 8 * 3_600_000)),
    ]);
  const totals = totalsEvents.map((event) => ({ at: event.at, meta: readHealthTotalsMeta(event.meta) }));

  const night = sleeps
    .filter((sleep) => sleep.endedAt && sleep.endedAt >= dayStart && sleep.endedAt < dayEnd)
    .sort((a, b) => (b.durationMinutes ?? 0) - (a.durationMinutes ?? 0))[0];
  const asleepMinutes = night?.endedAt ? asleepMinutesFor(totals, night.endedAt) : null;
  const stages = night?.endedAt ? stagesFor(totals, night.endedAt) : null;

  const estimate = night
    ? null
    : believableNight(
        estimateSleep({ active: activity.active, coveredThrough: activity.phoneThrough, morning: dayStart }),
      );
  const drinks = food.drinks.filter((drink) => drink.at < dayEnd);
  const coffees = drinks.filter((drink) => drink.kind === "coffee");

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
            stages,
            source: asleepMinutes === null ? "logged" : "apple_health",
          }
        : estimate
          ? {
              bedAt: estimate.start.toISOString(),
              wakeAt: estimate.end.toISOString(),
              inBedMinutes: Math.round((estimate.end.getTime() - estimate.start.getTime()) / 60000),
              asleepMinutes: estimate.asleepMinutes,
              stages: null,
              source: "phone_estimate",
            }
          : null,
    steps: day?.steps ?? null,
    exerciseMinutes: day?.exerciseMinutes ?? null,
    activeCalories: day?.activeCalories ?? null,
    restingCalories: day?.restingCalories ?? null,
    distanceMeters: day?.distanceMeters ?? null,
    flights: day?.flights ?? null,
    restingHeartRate: day?.restingHeartRate ?? null,
    respiratoryRate: day?.respiratoryRate ?? null,
    hrvMs: day?.hrvMs ?? null,
    weightKg:
      readWeightLogs(weightLogs).find((log) => log.at >= dayStart && log.at < dayEnd)?.kg ??
      day?.weightKg ??
      null,
    foodCalories: day?.foodCalories ?? null,
    waterMl: day?.waterMl ?? null,
    meals: food.meals
      .filter((meal) => meal.at < dayEnd)
      .map((meal) => ({
        id: meal.id,
        at: meal.at.toISOString(),
        meal: meal.kind,
        text: meal.text,
        protein: meal.protein,
        vegOrFruit: meal.plants,
        ateOut: meal.out,
        source: meal.source,
      })),
    drinks: {
      water: drinks.filter((drink) => drink.kind === "water").length,
      coffee: coffees.length,
      lastCoffeeAt: coffees[coffees.length - 1]?.at.toISOString() ?? null,
    },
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
        energyKcal: block.energyKcal ?? null,
        distanceMeters: block.distanceMeters ?? null,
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
