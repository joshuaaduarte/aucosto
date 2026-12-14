// Quiet days: when nothing has been logged by late morning and there's no
// plan, the app drafts the day so far for you instead of leaving it blank.
//
// The draft is built from two things the app already knows:
// - what the phone logged by itself (drives and walks, kept as they are), and
// - your usual day (day-template.ts), laid onto the hours the phone didn't see.
// Whatever is still uncovered becomes a "what was this?" row with one-tap
// names from what you usually log. Nothing is saved until you tap.
//
// Pure: no DB access. Tested in tests/quiet-day.test.ts.

import { formatMinutes } from "@/lib/learned-durations";

/** The card (and the midday nudge) only shows from this local hour. */
export const QUIET_FROM_HOUR = 11;
/** A usual block cut down to less than this by phone time is dropped. */
export const MIN_USUAL_MINUTES = 10;
/** Shorter uncovered stretches aren't worth a row. */
export const MIN_GAP_MINUTES = 30;
/** Rows on the card at most (oldest first). */
export const MAX_ROWS = 10;
/** When nothing says when the day started. */
export const FALLBACK_DAY_START_HOUR = 7;
/** How many one-tap names a gap row offers. */
export const MAX_LABELS = 5;

export const QUIET_DAY_NOTE = "Filled in from your usual day. Fix anything that's off.";

export type Span = { startsAt: Date; endsAt: Date };

export type QuietEntry = {
  startedAt: Date;
  endedAt: Date | null;
  /** Logged by the phone itself (drives, walks). */
  fromPhone: boolean;
};

/**
 * A quiet day: it's late morning or later, there's no plan for today, it
 * isn't a rest day, and the only time logged is what the phone added by
 * itself. A running timer or anything you (or Claude) logged means the day
 * is being tracked, so it isn't quiet.
 */
export function isQuietDay(input: {
  now: Date;
  entries: QuietEntry[];
  plannedBlocks: number;
  restDay: boolean;
}): boolean {
  if (input.now.getHours() < QUIET_FROM_HOUR) return false;
  if (input.restDay || input.plannedBlocks > 0) return false;
  return input.entries.every((entry) => entry.fromPhone && entry.endedAt !== null);
}

/**
 * When today started: the wake time if one was captured ("HH:MM"), else the
 * earliest of the first usual block and the first thing the phone logged,
 * else 7:00.
 */
export function quietDayStart(input: {
  now: Date;
  wakeTime: string | null;
  usual: Span[];
  phone: Span[];
}): Date {
  const day = new Date(input.now);
  day.setHours(0, 0, 0, 0);
  const [hour, minute] = (input.wakeTime ?? "").split(":").map(Number);
  if (input.wakeTime && Number.isFinite(hour) && Number.isFinite(minute)) {
    const wake = new Date(day);
    wake.setHours(hour!, minute!, 0, 0);
    if (wake < input.now) return wake;
  }
  const candidates = [...input.usual, ...input.phone]
    .map((span) => span.startsAt.getTime())
    .filter((time) => time >= day.getTime() && time < input.now.getTime());
  if (candidates.length > 0) return new Date(Math.min(...candidates));
  const fallback = new Date(day);
  fallback.setHours(FALLBACK_DAY_START_HOUR, 0, 0, 0);
  return fallback;
}

/** `span` minus every span in `cut`, in order, pieces only. */
export function subtractSpans(span: Span, cut: Span[]): Span[] {
  let pieces: Span[] = [{ startsAt: span.startsAt, endsAt: span.endsAt }];
  for (const c of cut) {
    const next: Span[] = [];
    for (const piece of pieces) {
      if (c.endsAt <= piece.startsAt || c.startsAt >= piece.endsAt) {
        next.push(piece);
        continue;
      }
      if (c.startsAt > piece.startsAt) next.push({ startsAt: piece.startsAt, endsAt: c.startsAt });
      if (c.endsAt < piece.endsAt) next.push({ startsAt: c.endsAt, endsAt: piece.endsAt });
    }
    pieces = next;
  }
  return pieces;
}

const minutesOf = (span: Span) => Math.round((span.endsAt.getTime() - span.startsAt.getTime()) / 60_000);

export type QuietRow =
  | { kind: "usual"; title: string; startsAt: Date; endsAt: Date; minutes: number }
  | { kind: "gap"; startsAt: Date; endsAt: Date; minutes: number };

/**
 * The day so far, as rows to confirm: usual blocks where the phone saw
 * nothing (cut around phone time), then uncovered stretches of 30+ minutes.
 * Phone entries themselves aren't rows: they're already logged.
 */
export function draftQuietDay(input: {
  now: Date;
  dayStart: Date;
  usual: Array<Span & { title: string }>;
  phone: Span[];
}): QuietRow[] {
  const window: Span = { startsAt: input.dayStart, endsAt: input.now };
  if (window.endsAt <= window.startsAt) return [];
  const taken: Span[] = [...input.phone];
  const rows: QuietRow[] = [];

  const usual = [...input.usual].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const block of usual) {
    const clipped: Span = {
      startsAt: block.startsAt < window.startsAt ? window.startsAt : block.startsAt,
      endsAt: block.endsAt > window.endsAt ? window.endsAt : block.endsAt,
    };
    if (clipped.endsAt <= clipped.startsAt) continue;
    for (const piece of subtractSpans(clipped, taken)) {
      const minutes = minutesOf(piece);
      if (minutes < MIN_USUAL_MINUTES) continue;
      rows.push({ kind: "usual", title: block.title, ...piece, minutes });
      taken.push(piece);
    }
  }

  for (const piece of subtractSpans(window, taken)) {
    const minutes = minutesOf(piece);
    if (minutes < MIN_GAP_MINUTES) continue;
    rows.push({ kind: "gap", ...piece, minutes });
  }

  rows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return rows.slice(0, MAX_ROWS);
}

export type QuietLabel = { label: string; category: string | null };

/**
 * One-tap names for a "what was this?" row: what you logged most (by time)
 * lately, phone trips left out.
 */
export function suggestQuietLabels(
  entries: Array<{ label: string; category: string | null; minutes: number; fromPhone: boolean }>,
  limit = MAX_LABELS,
): QuietLabel[] {
  const totals = new Map<string, { label: string; category: string | null; minutes: number }>();
  for (const entry of entries) {
    const label = entry.label.trim();
    if (!label || entry.fromPhone || entry.minutes <= 0) continue;
    const key = label.toLowerCase();
    const current = totals.get(key);
    if (current) current.minutes += entry.minutes;
    else totals.set(key, { label, category: entry.category, minutes: entry.minutes });
  }
  return [...totals.values()]
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, limit)
    .map(({ label, category }) => ({ label, category }));
}

// ── What the Today card gets (dates as ISO strings, times pre-formatted) ──

export type QuietRowView =
  | { kind: "usual"; title: string; startsAtIso: string; endsAtIso: string; when: string; minutes: number }
  | { kind: "gap"; startsAtIso: string; endsAtIso: string; when: string; minutes: number };

export type QuietPhoneView = { label: string; startsAtIso: string; endsAtIso: string; when: string; minutes: number };

export type QuietDayView =
  | {
      state: "draft";
      day: string;
      headline: string;
      rows: QuietRowView[];
      phone: QuietPhoneView[];
      labels: QuietLabel[];
      /** "Learning your usual weekend day · 0 of 4 planned days" when there's no usual day yet. */
      learning: string | null;
    }
  | { state: "filled"; day: string; count: number; minutes: number };

/** "Nothing logged since 7:10 AM" style headline for the card. */
export function quietHeadline(dayStart: Date, phoneMinutes: number): string {
  const since = dayStart.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return phoneMinutes > 0
    ? `Only your phone has logged anything since ${since} (${formatMinutes(phoneMinutes)} of drives and walks).`
    : `Nothing logged since ${since}.`;
}

/** The one midday push on a quiet day. Kind, short, one action. */
export function quietDayNudge(rows: number): { title: string; body: string; url: string } {
  return {
    title: "Quiet morning?",
    body:
      rows > 0
        ? "Nothing logged yet today. I drafted it from your usual day and what your phone saw: one tap to keep it."
        : "Nothing logged yet today. Tap to fill in the morning in a few seconds.",
    url: "/app#quiet-day",
  };
}
