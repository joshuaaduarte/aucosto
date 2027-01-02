// What the last return to the iPhone app found, shared by everything that acts
// on a return. "coming": Instagram's pause is on its way, so nothing else may
// redraw or move the page (that would cancel it). "unknown": couldn't ask.
// In a browser nothing ever checks, so it stays "none".

export type PauseOutcome = "none" | "coming" | "unknown";

let current: Promise<PauseOutcome> = Promise.resolve("none");

export function setPauseCheck(check: Promise<PauseOutcome>): void {
  current = check.catch(() => "unknown" as const);
}

export function pauseOutcome(): Promise<PauseOutcome> {
  return current;
}

let held = false;

/**
 * A pause question is on screen and not opened yet: redrawing it would only
 * ask the server for the same screen again, so the checks for changes and the
 * phone syncs leave it alone. Lifted once "Open" is picked, so coming back
 * from the app shows fresh minutes, and when the pause is left.
 */
export function holdPause(on: boolean): void {
  held = on;
}

export function pauseHeld(): boolean {
  return held;
}

/** Sent by the pause page once it is on screen. */
export const PAUSE_ARRIVED = "aucosto:pause-arrived";
