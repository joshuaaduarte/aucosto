"use client";

// Inside the iPhone app only: makes sure opening a watched app ends on that
// app's pause, fast, whatever page was left open here (src/lib/pause-handoff.ts).
//
// - Newer app builds call window.aucostoOpen(path) instead of loading a page:
//   the pause opens inside the page that's already running, under a cover that
//   shows at once.
// - On every return it asks /api/phone/pause-next. If a pause is waiting and
//   the app's own load doesn't land shortly, it goes there itself.
// - Leaving a pause puts the cover up, so coming back for Instagram never
//   flashes YouTube's old question.

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { isNativeAppUserAgent } from "@/lib/native-app";
import {
  NATIVE_LOAD_GRACE_MS,
  SOFT_LOAD_GRACE_MS,
  isPausePath,
  pauseAppFromPath,
  pausePath,
} from "@/lib/pause-handoff";
import { PauseCover } from "../pause/pause-cover";
import { PAUSE_ARRIVED, setPauseCheck, type PauseOutcome } from "./pause-check";

declare global {
  interface Window {
    /** Called by the iPhone app (AppViewController.swift). True: handled here. */
    aucostoOpen?: (path: string) => boolean;
  }
}

/** Don't hold the page's own refreshes longer than this for an answer. */
const CHECK_TIMEOUT_MS = 4_000;
/** The unnamed cover never outstays this on a slow connection. */
const BLANK_COVER_MS = 1_200;

const here = () => window.location.pathname + window.location.search;

export function PauseWatcher() {
  const router = useRouter();
  const pathname = usePathname();
  /** null: no cover. "": covered, not yet known what for. */
  const [cover, setCover] = useState<string | null>(null);

  useEffect(() => {
    if (!isNativeAppUserAgent(navigator.userAgent)) return;
    /** When each app's pause last got its page, on this phone's clock. */
    const served = new Map<string, number>();
    let going: string | null = null;
    let fallback: number | undefined;

    const serve = (app: string | null) => {
      if (app) served.set(app.toLowerCase(), Date.now());
    };

    const go = (app: string, soft: boolean) => {
      const path = pausePath(app, Date.now());
      going = app.toLowerCase();
      serve(app);
      setCover(app);
      window.clearTimeout(fallback);
      fallback = window.setTimeout(() => window.location.replace(path), soft ? SOFT_LOAD_GRACE_MS : NATIVE_LOAD_GRACE_MS);
      if (soft) router.replace(path);
    };

    const check = async (): Promise<PauseOutcome> => {
      try {
        const res = await fetch("/api/phone/pause-next", {
          cache: "no-store",
          credentials: "same-origin",
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        });
        if (going) return "coming";
        if (!res.ok) return "unknown";
        const { pause } = (await res.json()) as { pause: { app: string; ageMs: number } | null };
        if (going) return "coming";
        if (!pause || Date.now() - pause.ageMs <= (served.get(pause.app.toLowerCase()) ?? 0)) return "none";
        go(pause.app, false);
        return "coming";
      } catch {
        return going ? "coming" : "unknown";
      }
    };

    const runCheck = () => {
      const result = check();
      setPauseCheck(result);
      void result.then((outcome) => {
        if (outcome !== "coming") setCover(null);
      });
      window.setTimeout(() => setCover((shown) => (shown === "" ? null : shown)), BLANK_COVER_MS);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") runCheck();
      // Now, not at the next frame: iOS takes its picture of the page as it leaves.
      else if (isPausePath(here()) && !going) flushSync(() => setCover(""));
    };

    const onArrived = () => {
      window.clearTimeout(fallback);
      going = null;
      serve(pauseAppFromPath(here()));
      setCover(null);
      setPauseCheck(Promise.resolve("none"));
    };

    window.aucostoOpen = (path) => {
      const app = pauseAppFromPath(path);
      if (!app) return false;
      go(app, true);
      setPauseCheck(Promise.resolve("coming"));
      return true;
    };

    // The page may have been loaded as a pause, still streaming in.
    serve(pauseAppFromPath(here()));
    runCheck();
    // On the way down, before the page's own listeners read the outcome.
    window.addEventListener("visibilitychange", onVisibility, true);
    window.addEventListener(PAUSE_ARRIVED, onArrived);
    return () => {
      window.clearTimeout(fallback);
      delete window.aucostoOpen;
      window.removeEventListener("visibilitychange", onVisibility, true);
      window.removeEventListener(PAUSE_ARRIVED, onArrived);
    };
  }, [router]);

  if (cover === null || (cover === "" && !isPausePath(pathname))) return null;
  return (
    <div className="fixed inset-0 z-[70]">
      <PauseCover app={cover} />
    </div>
  );
}
