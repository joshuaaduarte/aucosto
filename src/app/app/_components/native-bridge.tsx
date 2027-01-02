"use client";

// Inside the iPhone app only (docs/ios-app.md): connects the web view to the
// app's native pieces. On open and whenever the app comes back to the front:
// - links this phone (a signed device token for widgets, the lock-screen
//   timer, Control Center, Siri and the Share sheet) the first time;
// - asks once for notifications, so nudges arrive as real iPhone ones;
// - redraws widgets and the lock-screen timer from the latest data;
// - syncs phone calendars both ways when that's turned on (Settings → This
//   iPhone), at most every 15 minutes;
// - turns what was added to the "Aucosto" Reminders list (Siri) into tasks;
// - reads the phone's motion history (drives, walks) for "Did these
//   happen?", at most every 20 minutes (asks for Motion & Fitness once).
// Renders nothing; in a browser it does nothing (the bridge is loaded lazily).

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isPausePath } from "@/lib/pause-handoff";
import { pauseHeld, pauseOutcome } from "./pause-check";
import { TIMER_CHANGED_EVENT } from "./native-bridge-events";

type NativeWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean } };

const ASKED_PUSH_KEY = "aucosto.native.askedPush";
const REFRESH_MIN_MS = 5_000;
/** On a pause, let it load and settle before the phone syncs share the connection. */
const PAUSE_FIRST_MS = 4_000;

// Resolves to whether the app's bridge is there, never to the bridge itself:
// Capacitor's plugin object answers every property, "then" included, so a
// promise that resolves to it never settles and everything after the await
// silently never runs.
async function ensureLinked(): Promise<boolean> {
  const { getBridge } = await import("@/lib/native/bridge");
  const bridge = getBridge();
  if (!bridge) return false;
  const status = await bridge.status();
  if (!status.linked) {
    const response = await fetch("/api/device/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(status.deviceId ? { deviceId: status.deviceId } : {}),
    });
    if (!response.ok) throw new Error(`Linking failed (${response.status})`);
    const linked = (await response.json()) as { token: string; deviceId: string; role: string; name: string | null };
    await bridge.link(linked);
  }
  if (status.push === "notDetermined" && !localStorage.getItem(ASKED_PUSH_KEY)) {
    localStorage.setItem(ASKED_PUSH_KEY, "1");
    await bridge.requestNotifications();
  }
  return true;
}

export function NativeBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const lastRefresh = useRef(0);
  const ready = useRef(false);

  useEffect(() => {
    if (!(window as NativeWindow).Capacitor?.isNativePlatform?.()) return;
    let running = false;
    const run = async () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      try {
        // A pause on its way comes first; the next return runs this.
        if ((await pauseOutcome()) === "coming") return;
        if (isPausePath(window.location.pathname)) await new Promise((done) => setTimeout(done, PAUSE_FIRST_MS));
        // Drives and walks first, and on their own: this only needs the
        // signed-in web view, so a failed link, calendar sync or widget
        // refresh must not keep the Motion & Fitness sheet from showing.
        // An older app build without the motion methods rejects here.
        const { getBridge, syncPhoneCalendars, syncPhoneMotion, syncReminders } = await import("@/lib/native/bridge");
        const newTrips = await syncPhoneMotion().catch((error) => {
          console.warn("[native] motion", error);
          return null;
        });
        if ((newTrips ?? 0) > 0 && !pauseHeld()) router.refresh();
        if (!(await ensureLinked())) return;
        const bridge = getBridge();
        if (!bridge) return;
        ready.current = true;
        lastRefresh.current = Date.now();
        await bridge.refresh();
        const tasks = await syncReminders().catch((error) => {
          console.warn("[native] reminders", error);
          return null;
        });
        if (tasks && !pauseHeld()) router.refresh();
        const outcome = await syncPhoneCalendars();
        const read = outcome?.read;
        if (read && read.created + read.updated + read.removed > 0 && !pauseHeld()) router.refresh();
      } catch (error) {
        console.warn("[native] bridge", error);
      } finally {
        running = false;
      }
    };
    void run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [router]);

  // A timer started or a task ticked on a page: redraw the lock screen and
  // widgets soon after (the server also pushes, once Apple push is set up).
  useEffect(() => {
    if (!ready.current || Date.now() - lastRefresh.current < REFRESH_MIN_MS) return;
    lastRefresh.current = Date.now();
    void import("@/lib/native/bridge").then(({ getBridge }) => getBridge()?.refresh().catch(() => undefined));
  }, [pathname]);

  useEffect(() => {
    if (!(window as NativeWindow).Capacitor?.isNativePlatform?.()) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onChange = () => {
      if (timer) clearTimeout(timer);
      // A beat later, so the server has the new state (and its calendar link).
      timer = setTimeout(() => {
        lastRefresh.current = Date.now();
        void import("@/lib/native/bridge").then(({ getBridge }) => getBridge()?.refresh().catch(() => undefined));
      }, 800);
    };
    window.addEventListener(TIMER_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(TIMER_CHANGED_EVENT, onChange);
      if (timer) clearTimeout(timer);
    };
  }, []);

  return null;
}
