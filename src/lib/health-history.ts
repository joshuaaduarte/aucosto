// Loader for the Health page (/app/health) and Today's Health tile. Composes
// the events, rhythms and time services only (no prisma here); every number
// it returns is worked out by the pure rules in src/lib/health-trends.ts.
//
// Where the data lives: day totals and nights the phone sent are
// `health.totals_synced` events (src/lib/health-sync.ts); hand-logged and
// Health-saved nights are sleep sessions; workouts are `health.synced` events;
// weights typed on the page are `health.weight_logged` events. No table of
// its own.

import "server-only";
import {
  HEALTH_BLOCK_LOGGED_EVENT,
  HEALTH_SYNCED_EVENT,
  HEALTH_TOTALS_EVENT,
  HEALTH_WEIGHT_LOGGED_EVENT,
  readWeightLogs,
  storedBlocksSince,
} from "@/lib/health-confirmations";
import { believableNight, estimateSleep, type SleepEstimate } from "@/lib/device-activity";
import { loadFoodLog, type FoodLog } from "@/lib/meal-log";
import { summarizeMeals, usualMeals, type MealSummary, type UsualMeal } from "@/lib/meals";
import {
  foldTotalsDays,
  foldTotalsNights,
  readHealthTotalsMeta,
  type HealthTotalsDay,
} from "@/lib/health-sync";
import {
  dataSources,
  dayKeyDate,
  dayKeysEnding,
  localDayKey,
  mergeNights,
  mergeSessions,
  nightMinutes,
  sessionsByWeek,
  summarizeSleep,
  summarizeWeight,
  usualFor,
  weekStartKey,
  weightReadings,
  type DataSource,
  type DayMeasure,
  type HealthNight,
  type HealthRange,
  type HealthSession,
  type SessionWeek,
  type SleepSummary,
  type WeightPoint,
  type WeightSummary,
} from "@/lib/health-trends";
import { getDeviceActivitySince } from "@/lib/services/device-activity";
import { findLatestEvent, listEventsOfTypeSince } from "@/lib/services/events";
import { listSleepSessions } from "@/lib/services/rhythms";
import { listEntriesBetween } from "@/lib/services/time";

/**
 * Josh's sleep targets (2026-12-03): in bed by 9 PM, up at 4:30 AM. Shown as
 * faint guides, never as a pass/fail. Minutes after midnight.
 */
export const SLEEP_TARGETS = { bedtime: 21 * 60, wake: 4 * 60 + 30 } as const;

/** Usual is the 28 days before today, so read a little further back than the window. */
const USUAL_DAYS = 28;

/** How far back nights are estimated from phone use: the phone posts every half hour, so this stays bounded. */
const ESTIMATE_DAYS = 30;

/** An estimate for each morning the phone reported past; callers let real nights win. */
function estimatesFor(
  activity: Awaited<ReturnType<typeof getDeviceActivitySince>>,
  keys: string[],
): SleepEstimate[] {
  return keys
    .map((key) =>
      believableNight(
        estimateSleep({ active: activity.active, coveredThrough: activity.phoneThrough, morning: startOfDayKey(key) }),
      ),
    )
    .filter((estimate): estimate is SleepEstimate => estimate !== null);
}

export type HealthHistory = {
  range: HealthRange;
  todayKey: string;
  /** Window dates, oldest first (today last). */
  keys: string[];
  lastSyncAt: Date | null;
  /** Anything at all from the phone or a hand log in the window. */
  hasAnyData: boolean;
  /** Which extra measures have shown up at least once (so empty cards can say what's missing). */
  seen: Record<DayMeasure | "weight" | "stages", boolean>;
  days: Map<string, HealthTotalsDay>;
  usual: Partial<Record<DayMeasure, number | null>>;
  nights: HealthNight[];
  lastNight: HealthNight | null;
  usualSleepMinutes: number | null;
  sleep: SleepSummary;
  sessions: HealthSession[];
  weeks: SessionWeek[];
  sessionsThisWeek: number;
  weights: WeightPoint[];
  weight: WeightSummary | null;
  /** Meals and drinks in the window, oldest first. */
  food: FoodLog;
  mealSummary: MealSummary;
  /** One-tap repeats for the meal form. */
  usualMeals: UsualMeal[];
  sources: DataSource[];
};

const MEASURES: DayMeasure[] = [
  "steps",
  "activeCalories",
  "restingCalories",
  "distanceMeters",
  "flights",
  "restingHeartRate",
  "respiratoryRate",
  "hrvMs",
  "foodCalories",
];

function startOfDayKey(key: string | undefined): Date {
  return dayKeyDate(key ?? "1970-01-01", 0, 0);
}

/** Everything the Health page shows for a window ending today. Reads only; never throws. */
export async function loadHealthHistory(
  userId: string,
  range: HealthRange,
  now: Date = new Date(),
): Promise<HealthHistory> {
  const todayKey = localDayKey(now);
  const keys = dayKeysEnding(todayKey, range);
  const readFrom = startOfDayKey(dayKeysEnding(todayKey, Math.max(range, USUAL_DAYS) + 1)[0]);
  const windowFrom = startOfDayKey(keys[0]);

  const settle = <T,>(promise: Promise<T>, fallback: T, what: string) =>
    promise.catch((error) => {
      console.error(`[health] ${what} failed`, error);
      return fallback;
    });

  const estimateKeys = dayKeysEnding(todayKey, ESTIMATE_DAYS);
  const entriesRead = settle(listEntriesBetween(userId, { from: readFrom, to: now }), [], "time");
  const [totalsEvents, latestTotals, latestBlocks, sleepSessions, blocks, loggedEvents, weightEvents, allEntries, foodLog, activity] =
    await Promise.all([
      settle(listEventsOfTypeSince(userId, HEALTH_TOTALS_EVENT, readFrom, { limit: 2500 }), [], "totals"),
      settle(findLatestEvent(userId, HEALTH_TOTALS_EVENT), null, "latest totals"),
      settle(findLatestEvent(userId, HEALTH_SYNCED_EVENT), null, "latest sync"),
      settle(listSleepSessions(userId, { from: readFrom, to: now }), [], "sleep"),
      settle(storedBlocksSince(userId, readFrom), [], "workouts"),
      settle(listEventsOfTypeSince(userId, HEALTH_BLOCK_LOGGED_EVENT, windowFrom, { limit: 500 }), [], "logged"),
      // Weight needs a week before the window for the first 7-day average.
      settle(
        listEventsOfTypeSince(userId, HEALTH_WEIGHT_LOGGED_EVENT, new Date(readFrom.getTime() - 7 * 86_400_000), {
          limit: 400,
        }),
        [],
        "weights",
      ),
      entriesRead,
      loadFoodLog(userId, readFrom, now, { entries: entriesRead }),
      getDeviceActivitySince(userId, new Date(startOfDayKey(estimateKeys[0]).getTime() - 8 * 3_600_000)),
    ]);
  const entries = allEntries.filter((entry) => !entry.endedAt || entry.endedAt > windowFrom);

  const totals = totalsEvents.map((event) => ({ at: event.at, meta: readHealthTotalsMeta(event.meta) }));
  const days = foldTotalsDays(totals);
  const allNights = mergeNights({ healthNights: foldTotalsNights(totals),
    sleepSessions,
    estimates: estimatesFor(activity, estimateKeys),
  });
  const inWindow = new Set(keys);
  const nights = allNights.filter((night) => inWindow.has(night.date));
  const lastNight = allNights[allNights.length - 1] ?? null;
  const priorNights = allNights.filter((night) => night.date < todayKey).slice(-USUAL_DAYS);

  const loggedIds = new Set(loggedEvents.map((event) => event.refId).filter(Boolean));
  const workouts = blocks
    .filter((block) => block.kind === "workout" && inWindow.has(localDayKey(block.startsAt)))
    .map((block) => ({ ...block, logged: loggedIds.has(block.id) }));
  const sessions = mergeSessions({ workouts, entries });
  const weeks = sessionsByWeek(sessions, keys);
  const thisWeek = weekStartKey(now);

  const weights = weightReadings({ days, logs: readWeightLogs(weightEvents) });

  const usual: HealthHistory["usual"] = {};
  for (const measure of MEASURES) usual[measure] = usualFor(days, todayKey, measure, USUAL_DAYS);

  const seen = {} as HealthHistory["seen"];
  for (const measure of MEASURES) {
    seen[measure] = [...days.values()].some((day) => typeof day[measure] === "number");
  }
  seen.weight = weights.length > 0;
  seen.stages = allNights.some((night) => night.stages !== null);

  const lastSyncAt =
    [latestTotals?.at, latestBlocks?.at]
      .filter((at): at is Date => Boolean(at))
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

  const food: FoodLog = {
    meals: foodLog.meals.filter((meal) => inWindow.has(localDayKey(meal.at))),
    drinks: foodLog.drinks.filter((drink) => inWindow.has(localDayKey(drink.at))),
  };
  const windowDays = keys.map((key) => days.get(key)).filter(Boolean);
  return {
    range,
    todayKey,
    keys,
    lastSyncAt,
    hasAnyData: windowDays.length > 0 || nights.length > 0 || sessions.length > 0 || weights.length > 0,
    seen,
    days,
    usual,
    nights,
    lastNight,
    usualSleepMinutes:
      priorNights.length >= 3
        ? priorNights.reduce((sum, night) => sum + nightMinutes(night), 0) / priorNights.length
        : null,
    sleep: summarizeSleep(nights, SLEEP_TARGETS),
    sessions: sessions.filter((session) => inWindow.has(localDayKey(session.startsAt))),
    weeks,
    sessionsThisWeek: weeks.find((week) => week.weekStart === thisWeek)?.total ?? 0,
    weights,
    weight: summarizeWeight(weights, keys),
    food,
    mealSummary: summarizeMeals(food.meals, keys, todayKey),
    usualMeals: usualMeals(foodLog.meals, now),
    sources: dataSources({
      days,
      nights: allNights,
      workoutDates: blocks.filter((block) => block.kind === "workout").map((block) => localDayKey(block.startsAt)),
      weights,
      todayKey,
    }),
  };
}

export type HealthGlance = {
  /** Last night: minutes asleep (or in bed for a hand log); null when none ended today. */
  sleepMinutes: number | null;
  stepsToday: number | null;
  mealsToday: number;
  /** sleepMinutes comes from the phone going quiet, not Health or a log. */
  sleepEstimated?: boolean;
};

/**
 * Today's Health tile: last night's sleep and steps so far. Null when the
 * phone has never sent anything and no sleep was logged, so the tile only
 * shows once there's something to show. Never throws.
 */
export async function loadHealthGlance(userId: string, now: Date = new Date()): Promise<HealthGlance | null> {
  try {
    const todayKey = localDayKey(now);
    const todayStart = startOfDayKey(todayKey);
    const nightFrom = new Date(todayStart.getTime() - 18 * 3_600_000);
    const [events, sessions, food] = await Promise.all([
      listEventsOfTypeSince(userId, HEALTH_TOTALS_EVENT, nightFrom, { limit: 40 }),
      listSleepSessions(userId, { from: nightFrom, to: now }),
      loadFoodLog(userId, todayStart, now),
    ]);
    const totals = events.map((event) => ({ at: event.at, meta: readHealthTotalsMeta(event.meta) }));
    const night = mergeNights({ healthNights: foldTotalsNights(totals), sleepSessions: sessions }).find(
      (candidate) => candidate.date === todayKey,
    );
    const steps = foldTotalsDays(totals).get(todayKey)?.steps ?? null;
    const mealsToday = food.meals.length;
    if (!night && steps === null && mealsToday === 0) return null;
    return { sleepMinutes: night ? nightMinutes(night) : null, stepsToday: steps, mealsToday };
  } catch (error) {
    console.error("[health] glance failed", error);
    return null;
  }
}
