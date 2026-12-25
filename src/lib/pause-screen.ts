// What the pause screen (/app/pause) says and offers. Pure: no DB.
//
// Opening a watched app means picking how long first: 5, 10 or 15 minutes.
// That pick is the pass (no second pause while it lasts), the phone says when
// it is over, and the next pause says how it went ("picked 5 min, stayed
// 22m"). Not opening stays the biggest button: in the one sec field study
// (PNAS 2023) the way out plus a short wait did the work, the words did not.

import { appUseTotals, type AppUseSession } from "./app-usage";
import { PAUSE_PASS_MINUTES, fmtMinutes } from "./phone-nudges";

/** Minutes offered when opening the app anyway. The last is the old pass length. */
export const PASS_CHOICES = [5, 10, PAUSE_PASS_MINUTES] as const;
/** Staying this much past the pick still counts as keeping to it. */
export const PICK_GRACE_MINUTES = 2;
/** From 9 PM to 4:30 AM the pause offers bed, not a task. */
export const LATE_FROM_HOUR = 21;
export const LATE_UNTIL_MINUTES = 4 * 60 + 30;

export function isPassChoice(minutes: unknown): minutes is (typeof PASS_CHOICES)[number] {
  return PASS_CHOICES.some((choice) => choice === minutes);
}

/** The minutes picked in a phone.pause_answered event, or null (skips, older opens, a chosen video). */
export function pickedMinutes(meta: unknown): number | null {
  const m = meta && typeof meta === "object" ? (meta as { choice?: unknown; minutes?: unknown }) : null;
  return m?.choice === "open" && isPassChoice(m.minutes) ? m.minutes : null;
}

export function isLateNight(at: Date): boolean {
  return at.getHours() >= LATE_FROM_HOUR || at.getHours() * 60 + at.getMinutes() < LATE_UNTIL_MINUTES;
}

export type PauseAnswer = { at: Date; app: string | null; meta: unknown };

export type PauseDay = {
  /** Pauses answered today, any choice, any app (rotates the quote). */
  answered: number;
  /** Times a watched app was opened anyway (grows the wait). A chosen video doesn't count. */
  opened: number;
  /** Times the app stayed shut. */
  turnedBack: number;
  /** This app's newest open with picked minutes. */
  lastPick: { at: Date; minutes: number } | null;
};

export function pauseDay(answers: PauseAnswer[], app: string): PauseDay {
  const day: PauseDay = { answered: answers.length, opened: 0, turnedBack: 0, lastPick: null };
  const key = app.trim().toLowerCase();
  for (const { at, app: answerApp, meta } of answers) {
    const m = (meta ?? {}) as { choice?: unknown; chosen?: unknown };
    if (m.choice === "skip") day.turnedBack += 1;
    if (m.choice === "open" && m.chosen !== true) day.opened += 1;
    const minutes = pickedMinutes(meta);
    if (minutes !== null && answerApp?.toLowerCase() === key && (!day.lastPick || at > day.lastPick.at)) {
      day.lastPick = { at, minutes };
    }
  }
  return day;
}

/** How the last pick went: minutes in the app since then, against the pick. Null with no pick or no time in it. */
export function lastPickLine(input: {
  pick: { at: Date; minutes: number } | null;
  app: string;
  sessions: AppUseSession[];
  now: Date;
}): string | null {
  const { pick, app, sessions, now } = input;
  if (!pick) return null;
  const key = app.trim().toLowerCase();
  const stayed = appUseTotals(sessions, pick.at, now).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
  if (stayed <= 0) return null;
  return stayed > pick.minutes + PICK_GRACE_MINUTES
    ? `Last time: picked ${pick.minutes} min, stayed ${fmtMinutes(stayed)}`
    : `Last time you kept to your ${pick.minutes} min`;
}

/** "Opened twice today, turned back once", or null on the first one. */
export function pauseTallyLine(day: Pick<PauseDay, "opened" | "turnedBack">): string | null {
  const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  if (day.opened > 0 && day.turnedBack > 0) {
    return `Opened ${times(day.opened)} today, turned back ${times(day.turnedBack)}`;
  }
  if (day.opened > 0) return `Opened ${times(day.opened)} today`;
  if (day.turnedBack > 0) return `Turned back ${times(day.turnedBack)} today`;
  return null;
}
