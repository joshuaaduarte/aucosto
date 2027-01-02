"use client";

// Keeps an open screen in step with writes made somewhere else — Claude
// logging time or starting a timer through the assistant API, the iPhone,
// another tab. Pages are server-rendered, so without this nothing changes
// until a reload.
//
// How: while the page is visible, poll /api/live (newest event marker) every
// LIVE_POLL_MS, and check right away when the app comes back to the front
// (visibilitychange / focus / pageshow / online — the iPhone app's webview
// fires visibilitychange on resume). When the marker moves, router.refresh()
// re-renders the server components in place (client state is kept). If the
// person is typing or has a sheet open, the redraw waits until they're done.
// Hidden tabs don't poll, and neither does an unanswered pause (pause-check.ts).

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { hourTurned, isBusy, LIVE_POLL_MS, LIVE_RESUME_MIN_GAP_MS, nextLiveAction } from "@/lib/live-refresh";
import { pauseHeld, pauseOutcome } from "./pause-check";
import { TIMER_CHANGED_EVENT } from "./native-bridge-events";

function personIsBusy(): boolean {
  const active = document.activeElement as HTMLElement | null;
  return isBusy({
    activeTag: active?.tagName,
    activeEditable: Boolean(active?.isContentEditable),
    bodyPosition: document.body.style.position,
  });
}

export function LiveRefresh() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const known = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let inflight = false;
    let pending = false;
    let lastCheck = 0;
    let drawnAt = Date.now();
    let retry: ReturnType<typeof setTimeout> | null = null;

    const redraw = () => {
      pending = false;
      drawnAt = Date.now();
      // Opening Instagram is on its way to its pause: a redraw now would cancel it.
      void pauseOutcome().then((outcome) => {
        if (outcome !== "coming" && !pauseHeld()) startTransition(() => router.refresh());
      });
      // A timer may have started or stopped: let the iPhone app redraw its
      // lock screen and widgets too (no-op on the web).
      window.dispatchEvent(new Event(TIMER_CHANGED_EVENT));
    };

    const check = async () => {
      if (inflight || document.visibilityState !== "visible") return;
      if (pauseHeld()) {
        // Opened straight onto a pause: whatever comes after it has changed.
        if (known.current === undefined) known.current = "before-pause";
        return;
      }
      inflight = true;
      lastCheck = Date.now();
      try {
        const res = await fetch("/api/live", { cache: "no-store", credentials: "same-origin" });
        if (!res.ok) return;
        const body = (await res.json()) as { marker?: string | null };
        const latest = body.marker ?? null;
        const action = nextLiveAction({ known: known.current, latest, busy: personIsBusy() });
        if (action === "baseline") known.current = latest;
        else if (action === "refresh") {
          known.current = latest;
          redraw();
        } else if (action === "defer") {
          known.current = latest;
          pending = true;
        } else if (window.location.pathname === "/app" && hourTurned(drawnAt, Date.now())) {
          // Today looks different in the morning, by day and in the evening.
          if (personIsBusy()) pending = true;
          else redraw();
        }
      } catch {
        // Offline or a blip: the next tick tries again.
      } finally {
        inflight = false;
      }
    };

    // A change arrived while they were typing / in a sheet: redraw once
    // they've left the field or closed it.
    const flushPending = () => {
      if (!pending) return;
      if (retry) clearTimeout(retry);
      retry = setTimeout(() => {
        if (pending && !personIsBusy() && document.visibilityState === "visible") redraw();
      }, 400);
    };

    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < LIVE_RESUME_MIN_GAP_MS) return;
      void check();
    };

    void check();
    const interval = setInterval(() => {
      if (pending) flushPending();
      void check();
    }, LIVE_POLL_MS);

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    document.addEventListener("focusout", flushPending);
    return () => {
      clearInterval(interval);
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
      document.removeEventListener("focusout", flushPending);
    };
  }, [router]);

  return null;
}
