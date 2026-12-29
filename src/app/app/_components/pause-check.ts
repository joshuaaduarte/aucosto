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

/** Sent by the pause page once it is on screen. */
export const PAUSE_ARRIVED = "aucosto:pause-arrived";
