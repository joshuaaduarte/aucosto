// Getting from "Instagram was just opened" to its pause screen inside the
// iPhone app. The app asks for the page itself, but that load can lose: iOS
// may have thrown away the page behind (YouTube uses a lot of memory) and
// reloads the old one on top, or the old page redraws after a new deploy.
// So on every return the web page asks the server whether a pause is waiting
// and goes there if the app's own load didn't. Pure: no DB, no DOM.

import { normalizeAppName } from "./app-usage";

/** A pause older than this was missed or abandoned; don't bring it up again. */
export const PENDING_PAUSE_MS = 60_000;
/** How long the app's own page load gets before the page goes there itself. */
export const NATIVE_LOAD_GRACE_MS = 2_500;
/** A move inside the page that hasn't landed by now is done as a full load. */
export const SOFT_LOAD_GRACE_MS = 5_000;

export type PauseSignal = { at: Date; app: string | null };

/** The pause that was called for and not answered yet, if the newest one is recent. */
export function pendingPause(shown: PauseSignal[], answered: PauseSignal[], now: Date): { app: string; ageMs: number } | null {
  const newest = shown.reduce<PauseSignal | null>((best, s) => (s.app && (!best || s.at > best.at) ? s : best), null);
  if (!newest?.app) return null;
  const ageMs = Math.max(0, now.getTime() - newest.at.getTime());
  if (ageMs > PENDING_PAUSE_MS) return null;
  const key = newest.app.toLowerCase();
  const done = answered.some((a) => a.app?.toLowerCase() === key && a.at >= newest.at);
  return done ? null : { app: newest.app, ageMs };
}

export function isPausePath(path: string): boolean {
  return path.split(/[?#]/)[0] === "/app/pause";
}

/** The app a pause address is for, or null when it isn't one. */
export function pauseAppFromPath(path: string): string | null {
  if (!isPausePath(path)) return null;
  return normalizeAppName(new URLSearchParams(path.split("?")[1]?.split("#")[0] ?? "").get("app"));
}

/** `t` makes each pause its own page, so a finished one never shows again. */
export function pausePath(app: string, t: number): string {
  return `/app/pause?${new URLSearchParams({ app, t: String(t) })}`;
}
