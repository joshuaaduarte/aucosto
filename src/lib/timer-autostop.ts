// Forgotten timers end themselves. The "still on this?" ask (learned-durations
// `timerCheck`) is only useful if it reaches you, and often it doesn't: the
// iPhone build has no push, and the timer bar only asks while the app is open.
// So a timer that is past its check time with no answer for an hour is
// stopped at the best guess of when it really ended:
//
// - linked to a planned block: the block's planned end (or the planned length
//   from the start, when the block ended before the timer began);
// - with 8+ real sessions of history: the usual length;
// - otherwise: the 4-hour forgotten-timer mark.
//
// The entry is marked "(est.)" so it never teaches learned durations, it is
// listed on Today with Undo, and the planned blocks after it come back in
// "Did these happen?" because nothing covers them any more. "Keep going"
// (timer bar) or "15 more" (iPhone) pushes the stop back.
//
// Pure: no DB. Tested in tests/timer-autostop.test.ts.

import { ESTIMATED_MARKER, type TimerCheck } from "@/lib/learned-durations";

/** The event recorded when a forgotten timer was stopped automatically. */
export const TIMER_AUTO_STOPPED_EVENT = "time.auto_stopped";

/** How long past the check time (or a snooze) before the timer is stopped. */
export const AUTO_STOP_AFTER_MINUTES = 60;

/** Undo on an automatic stop counts as "Keep going" for this long. */
export const UNDO_KEEPS_GOING_MINUTES = 120;

/** Appended to the entry's notes; carries the "(est.)" marker. */
export const AUTO_STOP_NOTE = `${ESTIMATED_MARKER} Stopped automatically: it ran long with no answer.`;

const MINUTE = 60_000;

/** When the timer will be stopped if nobody answers. */
export function autoStopAt(check: Pick<TimerCheck, "checkAt">, snoozeUntil: Date | null = null): Date {
  const base = Math.max(check.checkAt.getTime(), snoozeUntil?.getTime() ?? 0);
  return new Date(base + AUTO_STOP_AFTER_MINUTES * MINUTE);
}

/** Where the entry should end: the best guess of when you really stopped. */
export function guessedEnd(input: {
  check: TimerCheck;
  startedAt: Date;
  /** The linked block's planned end (the kept original if it moved). */
  plannedEndsAt: Date | null;
  now: Date;
}): Date {
  const start = input.startedAt.getTime();
  const { check } = input;
  let end: number;
  if (check.reason === "plan" && check.plannedMinutes) {
    const plannedEnd = input.plannedEndsAt?.getTime() ?? 0;
    end = plannedEnd > start ? plannedEnd : start + check.plannedMinutes * MINUTE;
  } else if (check.reason === "history" && check.usualMinutes) {
    end = start + check.usualMinutes * MINUTE;
  } else {
    end = check.checkAt.getTime();
  }
  // Never before a minute in, never after now.
  return new Date(Math.min(input.now.getTime(), Math.max(start + MINUTE, end)));
}

export type AutoStopDecision = { stop: false } | { stop: true; endAt: Date };

/** Should the running timer be stopped now, and where. */
export function autoStopDecision(input: {
  check: TimerCheck;
  startedAt: Date;
  plannedEndsAt: Date | null;
  /** The latest "Keep going" / "15 more", if any. */
  snoozeUntil: Date | null;
  now: Date;
}): AutoStopDecision {
  if (input.now < autoStopAt(input.check, input.snoozeUntil)) return { stop: false };
  return { stop: true, endAt: guessedEnd(input) };
}

/** The entry's notes once stopped: what was there, plus the marker. */
export function autoStopNotes(notes: string | null): string {
  const kept = notes?.trim();
  return kept ? `${kept}\n${AUTO_STOP_NOTE}` : AUTO_STOP_NOTE;
}

const clock = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Push after a stop: what happened and that it can be undone. */
export function autoStopPushCopy(input: { label: string; endAt: Date }): { title: string; body: string; url: string } {
  return {
    title: `Stopped ${input.label}`,
    body: `It ran long with no answer, so it now ends at ${clock(input.endAt)}. Undo or fix it on Today.`,
    url: "/app",
  };
}

/** The line under "Still on …?": when it stops by itself, and where it will end. */
export function autoStopLine(input: { stopAt: Date; endAt: Date }): string {
  return `No answer by ${clock(input.stopAt)} and it will be set to end at ${clock(input.endAt)}.`;
}
