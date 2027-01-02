"use client";

// Inside the iPhone app only (docs/ios-app.md): reads the last few days of
// Apple Health on the phone and sends them to /api/apple-health/app, so
// habits fill in, last night's sleep is logged, workouts / meditation show
// up in "Did these happen?", and the Health page stays current. Runs on open
// and whenever the app comes back to the front, at most every 20 minutes.
// Renders nothing; in a browser it does nothing at all. The reading itself
// lives in apple-health-read.ts (shared with the Health page's button).

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  HEALTH_DISABLED_KEY,
  HEALTH_LAST_SYNC_KEY,
  extendedHealthOn,
  isNativeApp,
  readAndSendAppleHealth,
} from "./apple-health-read";
import { pauseHeld } from "./pause-check";

const MIN_INTERVAL_MS = 20 * 60 * 1000;
const LOOKBACK_DAYS = 2;

export function NativeHealthSync() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativeApp()) return;
    let running = false;

    const run = async () => {
      if (running || document.visibilityState !== "visible") return;
      try {
        if (localStorage.getItem(HEALTH_DISABLED_KEY)) return;
        const last = Number(localStorage.getItem(HEALTH_LAST_SYNC_KEY) ?? 0);
        if (Date.now() - last < MIN_INTERVAL_MS) return;
        running = true;
        const { changed, disabled } = await readAndSendAppleHealth({
          lookbackDays: LOOKBACK_DAYS,
          extended: extendedHealthOn(),
        });
        if (disabled) localStorage.setItem(HEALTH_DISABLED_KEY, "1");
        localStorage.setItem(HEALTH_LAST_SYNC_KEY, String(Date.now()));
        if (changed && !pauseHeld()) router.refresh();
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
