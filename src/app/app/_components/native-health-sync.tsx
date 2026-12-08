"use client";

// Inside the iPhone app only (docs/ios-app.md): reads the last few days of
// Apple Health on the phone and sends them to /api/apple-health/app, so
// habits fill in, last night's sleep is logged, and workouts / meditation show
// up in "Did these happen?". Runs on open and whenever the app comes back to
// the front, at most every 20 minutes. Renders nothing; in a browser it does
// nothing at all (the plugin is only loaded inside the app).

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const LAST_SYNC_KEY = "aucosto.healthSync.lastAt";
const DISABLED_KEY = "aucosto.healthSync.disabled";
const MIN_INTERVAL_MS = 20 * 60 * 1000;
const LOOKBACK_DAYS = 2;
const ASLEEP = new Set(["asleep", "rem", "deep", "light"]);

type NativeWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean } };

const localDayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

async function readAndSend(): Promise<{ changed: boolean; disabled: boolean }> {
  const { Health } = await import("@capgo/capacitor-health");
  const availability = await Health.isAvailable();
  if (!availability.available) return { changed: false, disabled: true };

  // iOS shows the permission sheet only the first time; later calls are no-ops.
  await Health.requestAuthorization({
    read: ["sleep", "workouts", "mindfulness", "steps", "exerciseTime"],
  });

  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - LOOKBACK_DAYS);
  start.setHours(0, 0, 0, 0);
  // Sleep that ended this morning started last evening: look back further.
  const sleepStart = new Date(start.getTime() - 12 * 60 * 60 * 1000);
  const endDate = now.toISOString();

  const settle = <T,>(promise: Promise<T>, fallback: T) => promise.catch(() => fallback);
  const [sleep, mindful, workouts, steps, exercise] = await Promise.all([
    settle(Health.readSamples({ dataType: "sleep", startDate: sleepStart.toISOString(), endDate, limit: 2000 }), { samples: [] }),
    settle(Health.readSamples({ dataType: "mindfulness", startDate: start.toISOString(), endDate, limit: 200 }), { samples: [] }),
    settle(Health.queryWorkouts({ startDate: start.toISOString(), endDate, limit: 100 }), { workouts: [] }),
    settle(
      Health.queryAggregated({ dataType: "steps", startDate: start.toISOString(), endDate, bucket: "day", aggregation: "sum" }),
      { samples: [] },
    ),
    settle(
      Health.queryAggregated({ dataType: "exerciseTime", startDate: start.toISOString(), endDate, bucket: "day", aggregation: "sum" }),
      { samples: [] },
    ),
  ]);

  const body = {
    sleep: sleep.samples
      .filter((sample) => !sample.sleepState || ASLEEP.has(sample.sleepState))
      .map((sample) => ({ start: sample.startDate, end: sample.endDate })),
    mindful: mindful.samples.map((sample) => ({ start: sample.startDate, end: sample.endDate })),
    workouts: workouts.workouts.map((workout) => ({
      start: workout.startDate,
      end: workout.endDate,
      type: workout.workoutType,
    })),
    steps: steps.samples.map((sample) => ({ date: localDayKey(sample.startDate), value: sample.value })),
    exerciseMinutes: exercise.samples.map((sample) => ({ date: localDayKey(sample.startDate), value: sample.value })),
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
    changed: (result.habits?.length ?? 0) > 0 || (result.sleepLogged ?? 0) > 0 || (result.newBlocks ?? 0) > 0,
    disabled: false,
  };
}

export function NativeHealthSync() {
  const router = useRouter();

  useEffect(() => {
    if (!(window as NativeWindow).Capacitor?.isNativePlatform?.()) return;
    let running = false;

    const run = async () => {
      if (running || document.visibilityState !== "visible") return;
      try {
        if (localStorage.getItem(DISABLED_KEY)) return;
        const last = Number(localStorage.getItem(LAST_SYNC_KEY) ?? 0);
        if (Date.now() - last < MIN_INTERVAL_MS) return;
        running = true;
        const { changed, disabled } = await readAndSend();
        if (disabled) localStorage.setItem(DISABLED_KEY, "1");
        localStorage.setItem(LAST_SYNC_KEY, String(Date.now()));
        if (changed) router.refresh();
      } catch (error) {
        console.warn("[health] sync failed", error);
      } finally {
        running = false;
      }
    };

    void run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [router]);

  return null;
}
