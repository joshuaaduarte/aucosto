"use client";

// Reads Apple Health on the phone (iPhone app only, docs/ios-app.md) and
// posts it to /api/apple-health/app. Shared by the background sync on every
// open (native-health-sync.tsx) and the Health page's "Bring in more from
// Apple Health" button (health/_components/health-connect.tsx).
//
// Two sets of measures: the first set has been asked for since the Health
// build; the extra set (calories, distance, heart, weight, workout details)
// is only asked for when the person taps the button on the Health page, so
// no permission sheet ever pops up on Today unasked. Which set is on lives in
// localStorage; iOS never tells an app whether reading was allowed.

export const HEALTH_EXTENDED_KEY = "aucosto.healthSync.extended";
/** Calories eaten and water from another food app: its own switch, asked for on the Food card. */
export const HEALTH_FOOD_KEY = "aucosto.healthSync.food";
export const HEALTH_LAST_SYNC_KEY = "aucosto.healthSync.lastAt";
export const HEALTH_DISABLED_KEY = "aucosto.healthSync.disabled";

const BASE_TYPES = ["sleep", "workouts", "mindfulness", "steps", "exerciseTime"] as const;
const EXTENDED_TYPES = [
  "calories",
  "basalCalories",
  "distance",
  "flightsClimbed",
  "restingHeartRate",
  "respiratoryRate",
  "heartRateVariability",
  "weight",
] as const;
const FOOD_TYPES = ["dietaryEnergyConsumed", "dietaryWater"] as const;

type NativeWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean } };

export function isNativeApp(): boolean {
  return typeof window !== "undefined" && Boolean((window as NativeWindow).Capacitor?.isNativePlatform?.());
}

export function extendedHealthOn(): boolean {
  try {
    return localStorage.getItem(HEALTH_EXTENDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function foodHealthOn(): boolean {
  try {
    return localStorage.getItem(HEALTH_FOOD_KEY) === "1";
  } catch {
    return false;
  }
}

const localDayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

const STAGE: Record<string, "deep" | "rem" | "core" | "asleep"> = {
  asleep: "asleep",
  deep: "deep",
  rem: "rem",
  light: "core",
};

export type HealthReadResult = { changed: boolean; disabled: boolean };

/**
 * Read the last `lookbackDays` days and send them. `extended` asks for (and
 * reads) the extra measures; iOS shows its sheet only for types it hasn't
 * asked about before.
 */
export async function readAndSendAppleHealth(options: {
  lookbackDays: number;
  extended: boolean;
}): Promise<HealthReadResult> {
  const { Health } = await import("@capgo/capacitor-health");
  const availability = await Health.isAvailable();
  if (!availability.available) return { changed: false, disabled: true };

  const food = foodHealthOn();
  await Health.requestAuthorization({
    read: [...BASE_TYPES, ...(options.extended ? EXTENDED_TYPES : []), ...(food ? FOOD_TYPES : [])],
  });

  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - options.lookbackDays);
  start.setHours(0, 0, 0, 0);
  // Sleep that ended on the first morning started the evening before.
  const sleepStart = new Date(start.getTime() - 12 * 60 * 60 * 1000);
  const startDate = start.toISOString();
  const endDate = now.toISOString();
  const sampleLimit = Math.max(2000, options.lookbackDays * 160);

  const settle = <T,>(promise: Promise<T>, fallback: T) => promise.catch(() => fallback);
  const noSamples = { samples: [] as Array<{ startDate: string; value: number }> };
  const daily = (dataType: string, aggregation: "sum" | "average") =>
    settle(
      Health.queryAggregated({
        dataType: dataType as never,
        startDate,
        endDate,
        bucket: "day",
        aggregation,
      }),
      noSamples,
    );

  const [sleep, mindful, workouts, steps, exercise] = await Promise.all([
    settle(Health.readSamples({ dataType: "sleep", startDate: sleepStart.toISOString(), endDate, limit: sampleLimit }), {
      samples: [],
    }),
    settle(Health.readSamples({ dataType: "mindfulness", startDate, endDate, limit: 600 }), { samples: [] }),
    settle(Health.queryWorkouts({ startDate, endDate, limit: 300 }), { workouts: [] }),
    daily("steps", "sum"),
    daily("exerciseTime", "sum"),
  ]);

  const toTotals = (result: { samples: Array<{ startDate: string; value: number }> }) =>
    result.samples
      .filter((sample) => Number.isFinite(sample.value))
      .map((sample) => ({ date: localDayKey(sample.startDate), value: sample.value }));

  let extras: Record<string, Array<{ date: string; value: number }>> = {};
  if (options.extended) {
    const [active, resting, distance, flights, restingHr, breathing, hrv, weight] = await Promise.all([
      daily("calories", "sum"),
      daily("basalCalories", "sum"),
      daily("distance", "sum"),
      daily("flightsClimbed", "sum"),
      daily("restingHeartRate", "average"),
      daily("respiratoryRate", "average"),
      daily("heartRateVariability", "average"),
      settle(Health.readSamples({ dataType: "weight", startDate, endDate, limit: 400, ascending: true }), {
        samples: [],
      }),
    ]);
    // One weight per day: the last reading wins.
    const weights = new Map<string, number>();
    for (const sample of weight.samples) weights.set(localDayKey(sample.startDate), sample.value);
    extras = {
      activeCalories: toTotals(active),
      restingCalories: toTotals(resting),
      distanceMeters: toTotals(distance),
      flights: toTotals(flights),
      restingHeartRate: toTotals(restingHr).filter((total) => total.value > 0),
      respiratoryRate: toTotals(breathing).filter((total) => total.value > 0),
      hrvMs: toTotals(hrv).filter((total) => total.value > 0),
      weightKg: [...weights.entries()].map(([date, value]) => ({ date, value })),
    };
  }

  if (food) {
    const [eaten, water] = await Promise.all([daily("dietaryEnergyConsumed", "sum"), daily("dietaryWater", "sum")]);
    extras.foodCalories = toTotals(eaten).filter((total) => total.value > 0);
    // HealthKit gives liters.
    extras.waterMl = toTotals(water)
      .filter((total) => total.value > 0)
      .map((total) => ({ ...total, value: total.value * 1000 }));
  }

  const body = {
    sleep: sleep.samples
      .filter((sample) => !sample.sleepState || sample.sleepState in STAGE)
      .map((sample) => ({
        start: sample.startDate,
        end: sample.endDate,
        stage: sample.sleepState ? STAGE[sample.sleepState] : undefined,
      })),
    mindful: mindful.samples.map((sample) => ({ start: sample.startDate, end: sample.endDate })),
    workouts: workouts.workouts.map((workout) => ({
      start: workout.startDate,
      end: workout.endDate,
      type: workout.workoutType,
      energyKcal: options.extended ? (workout.totalEnergyBurned ?? null) : null,
      distanceMeters: options.extended ? (workout.totalDistance ?? null) : null,
    })),
    steps: toTotals(steps),
    exerciseMinutes: toTotals(exercise),
    ...extras,
  };

  const response = await fetch("/api/apple-health/app", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  if (response.status === 403) return { changed: false, disabled: true };
  if (!response.ok) throw new Error(`Health sync failed (${response.status})`);
  const result = (await response.json()) as { habits?: unknown[]; sleepLogged?: number; newBlocks?: number };
  return {
    changed:
      options.lookbackDays > 3 ||
      (result.habits?.length ?? 0) > 0 ||
      (result.sleepLogged ?? 0) > 0 ||
      (result.newBlocks ?? 0) > 0,
    disabled: false,
  };
}
