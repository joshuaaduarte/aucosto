// Pure rules for keeping open screens in step with writes made elsewhere
// (Claude through the assistant API, the iPhone, another tab). The client
// (`_components/live-refresh.tsx`) polls /api/live for the newest event marker
// and asks these rules what to do. No DB, no DOM: tested in tests/live-refresh.test.ts.

/** How often an open, visible screen checks for changes. */
export const LIVE_POLL_MS = 10_000;

/** After coming back to the app, a check can run this soon after the last one. */
export const LIVE_RESUME_MIN_GAP_MS = 1_500;

export type LiveAction =
  /** First answer since the page loaded: remember it, nothing to redraw. */
  | "baseline"
  /** Nothing changed. */
  | "none"
  /** Something changed: redraw the page now. */
  | "refresh"
  /** Something changed, but the person is typing or has a sheet open: wait. */
  | "defer";

export function nextLiveAction(input: {
  known: string | null | undefined;
  latest: string | null;
  busy: boolean;
}): LiveAction {
  if (input.known === undefined) return "baseline";
  if (input.latest === input.known) return "none";
  // A marker can only disappear if every event was deleted; treat as a change.
  return input.busy ? "defer" : "refresh";
}

/** Today changes with the hour: a screen left open redraws when it turns. */
export function hourTurned(drawnAt: number, now: number): boolean {
  const drawn = new Date(drawnAt);
  const current = new Date(now);
  return drawn.getHours() !== current.getHours() || drawn.toDateString() !== current.toDateString();
}

/**
 * Is the person in the middle of something a redraw could disturb? Typing in
 * a field, or a modal / bottom sheet open (they lock body scroll by fixing it).
 */
export function isBusy(input: {
  activeTag: string | null | undefined;
  activeEditable: boolean;
  bodyPosition: string | null | undefined;
}): boolean {
  const tag = (input.activeTag ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (input.activeEditable) return true;
  return input.bodyPosition === "fixed";
}
