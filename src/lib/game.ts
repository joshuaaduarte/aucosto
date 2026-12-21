// The game layer on top of the weekly app streak: what makes coming back feel
// like progress without guilt. Ideas taken from Duolingo's published tests,
// fitted to one person (and a partner):
//
// - "You vs last you" — a league with one rival: your own recent weeks. Counts
//   finished things (tasks done, habits ticked, reflections, morning routines,
//   weekly reviews), never starts, and compares this week so far with your
//   usual at the same point of the week.
// - 7-day challenges — Duolingo's streak wager lifted 7-day retention 14%. A
//   challenge has a real end date (an outside deadline), and a miss just ends
//   it: there is no "failed" wording anywhere.
// - Milestones — 7, 30, 66, 100… days showing up, all time. The count only
//   grows, so there's nothing to lose.
// - Year grid — every day showed up, for the usage page.
// - Our week — the days both people in a household showed up.
//
// Pure and tested in tests/game.test.ts. No DB access here.

import { isShowUpEvent, streakDayKey, type StreakEvent } from "./app-streak";
import { weekStartOf } from "./insights/shared";

function addDays(date: Date, days: number): Date {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

function metaField(meta: unknown, field: string): unknown {
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    return (meta as Record<string, unknown>)[field];
  }
  return undefined;
}

/** Local noon of a YYYY-MM-DD key (noon keeps DST shifts off the day edge). */
export function dayFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// ── You vs last you ────────────────────────────────────────────────────────

export type WinKind = "task" | "habit" | "reflection" | "routine" | "review";

/** Event types that mean something got finished, and what kind. */
export const WIN_TYPES: Readonly<Record<string, WinKind>> = {
  "do.completed": "task",
  "habit.logged": "habit",
  "reflect.saved": "reflection",
  "rhythm.ended": "routine",
  "review.saved": "review",
};

export type WinEvent = StreakEvent & { refId?: string | null };

/** How many weeks back "your usual" looks. */
export const USUAL_WEEKS = 4;

/**
 * One win per finished thing: a habit ticked twice in a day, or a reflection
 * saved twice, is still one. Another person's writes never count, but an
 * agent logging what the person did does (it's in WIN_TYPES on purpose).
 */
export function winKeys(events: WinEvent[], personId: string): Array<{ key: string; at: Date }> {
  const seen = new Set<string>();
  const wins: Array<{ key: string; at: Date }> = [];
  for (const event of events) {
    const kind = WIN_TYPES[event.type];
    if (!kind) continue;
    if (event.userId !== personId) continue;
    const actor = metaField(event.meta, "actorUserId");
    if (typeof actor === "string" && actor && actor !== personId) continue;
    const day = streakDayKey(event.at);
    let key: string;
    if (kind === "habit") key = `habit:${event.refId ?? "?"}:${day}`;
    else if (kind === "reflection") key = `reflection:${day}`;
    else if (kind === "task") key = `task:${event.refId ?? event.at.getTime()}:${day}`;
    else key = `${kind}:${event.refId ?? event.at.getTime()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    wins.push({ key, at: event.at });
  }
  return wins;
}

export type WinsWeek = {
  /** Finished things this week so far (Monday to now). */
  thisWeek: number;
  /** Your average over the last USUAL_WEEKS weeks at this same point of the week. */
  usualByNow: number;
  /** Most finished in one full week in the window (before this week). */
  bestWeek: number;
  /** This week already beat every earlier week in the window. */
  isBest: boolean;
  /** Earlier weeks had anything to compare with. */
  hasHistory: boolean;
  weekdayName: string;
};

export function buildWinsWeek(input: {
  events: WinEvent[];
  personId: string;
  now: Date;
  windowWeeks: number;
}): WinsWeek {
  const wins = winKeys(input.events, input.personId);
  const monday = weekStartOf(input.now);
  const count = (from: Date, to: Date) =>
    wins.filter((win) => win.at >= from && win.at < to).length;

  const thisWeek = count(monday, input.now);
  let usualTotal = 0;
  for (let back = 1; back <= USUAL_WEEKS; back += 1) {
    usualTotal += count(addDays(monday, -7 * back), addDays(input.now, -7 * back));
  }
  let bestWeek = 0;
  let hasHistory = false;
  for (let back = 1; back < input.windowWeeks; back += 1) {
    const start = addDays(monday, -7 * back);
    const total = count(start, addDays(start, 7));
    if (total > 0) hasHistory = true;
    bestWeek = Math.max(bestWeek, total);
  }
  return {
    thisWeek,
    usualByNow: Math.round(usualTotal / USUAL_WEEKS),
    bestWeek,
    isBest: hasHistory && thisWeek > bestWeek,
    hasHistory,
    weekdayName: WEEKDAY_NAMES[input.now.getDay()]!,
  };
}

/** "14 finished this week · your usual by Thursday is 11". Never scolds. */
export function winsLine(wins: WinsWeek): string {
  const done = `${wins.thisWeek} finished this week`;
  if (!wins.hasHistory) return done;
  if (wins.isBest) return `${done} · best week yet`;
  if (wins.thisWeek > wins.usualByNow) {
    return `${done} · ${wins.thisWeek - wins.usualByNow} ahead of your usual`;
  }
  return `${done} · your usual by ${wins.weekdayName} is ${wins.usualByNow}`;
}

// ── Milestones ─────────────────────────────────────────────────────────────

export const SHOW_UP_MILESTONES = [7, 30, 66, 100, 150, 200, 300, 365, 500, 730, 1000] as const;

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

export type Milestones = {
  /** Every day ever showed up. */
  totalDays: number;
  /** Set on the day a milestone is reached: today made it the Nth day. */
  reachedToday: number | null;
  next: { at: number; left: number } | null;
};

export function buildMilestones(totalDays: number, showedUpToday: boolean): Milestones {
  const reached = SHOW_UP_MILESTONES.find((m) => m === totalDays);
  const nextAt = SHOW_UP_MILESTONES.find((m) => m > totalDays);
  return {
    totalDays,
    reachedToday: showedUpToday && reached ? reached : null,
    next: nextAt ? { at: nextAt, left: nextAt - totalDays } : null,
  };
}

export function milestoneLine(milestones: Milestones): string | null {
  if (!milestones.reachedToday) return null;
  return `🎉 ${ordinal(milestones.reachedToday)} day showing up`;
}

/**
 * Grouped event rows (one per user, type, local day, agent stamp and actor)
 * back into show-up day keys. The all-time count reads these instead of
 * every event.
 */
export type ShowUpDayRow = {
  userId: string;
  type: string;
  day: string;
  via: string | null;
  actor: string | null;
};

export function showUpDaysFromRows(
  rows: ShowUpDayRow[],
  personId: string,
  areas: ReadonlySet<string> | null = null,
): Set<string> {
  const days = new Set<string>();
  for (const row of rows) {
    const meta: Record<string, string> = {};
    if (row.via) meta.via = row.via;
    if (row.actor) meta.actorUserId = row.actor;
    const event: StreakEvent = { userId: row.userId, type: row.type, at: dayFromKey(row.day), meta };
    if (isShowUpEvent(event, personId, areas)) days.add(row.day);
  }
  return days;
}

// ── Year grid ──────────────────────────────────────────────────────────────

export type YearCell = { key: string; state: "done" | "rest" | "none" | "future" };

/** Columns of Monday-first weeks ending with this week, oldest first. */
export function buildYearGrid(input: {
  activeDays: Set<string>;
  restDays: Set<string>;
  now: Date;
  weeks?: number;
}): YearCell[][] {
  const weeks = input.weeks ?? 53;
  const todayKey = streakDayKey(input.now);
  const firstMonday = addDays(weekStartOf(input.now), -7 * (weeks - 1));
  const columns: YearCell[][] = [];
  for (let w = 0; w < weeks; w += 1) {
    const column: YearCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const key = streakDayKey(addDays(firstMonday, w * 7 + d));
      let state: YearCell["state"];
      if (key > todayKey) state = "future";
      else if (input.activeDays.has(key)) state = "done";
      else if (input.restDays.has(key)) state = "rest";
      else state = "none";
      column.push({ key, state });
    }
    columns.push(column);
  }
  return columns;
}

/** Longest run of consecutive showed-up days (rest days bridge, never add). */
export function longestDayRun(activeDays: Set<string>, restDays: Set<string>): number {
  const keys = [...activeDays].sort();
  if (keys.length === 0) return 0;
  let best = 0;
  let run = 0;
  const first = dayFromKey(keys[0]!);
  const last = dayFromKey(keys[keys.length - 1]!);
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const key = streakDayKey(date);
    if (activeDays.has(key)) {
      run += 1;
      best = Math.max(best, run);
    } else if (!restDays.has(key)) {
      run = 0;
    }
  }
  return best;
}

// ── 7-day challenges ───────────────────────────────────────────────────────

export const CHALLENGE_STARTED_EVENT = "streak.challenge_started";
export const CHALLENGE_STOPPED_EVENT = "streak.challenge_stopped";
export const CHALLENGE_DAYS = 7;
/** A finished challenge stays on Today this many days after its last day. */
export const CHALLENGE_RESULT_DAYS = 2;

export type ChallengeKind = "habit" | "app" | "accounted";

/** A day counts for an "accounted" challenge from this share of it on. */
export const ACCOUNTED_PCT = 80;
export const ACCOUNTED_TITLE = `${ACCOUNTED_PCT}% of the day accounted for`;

/**
 * Days that reached the share. Today never counts yet: a morning at 100% can
 * still end at 60%.
 */
export function accountedDayKeys(pctByDay: ReadonlyMap<string, number>, now: Date): Set<string> {
  const todayKey = streakDayKey(now);
  return new Set([...pctByDay].filter(([key, pct]) => key < todayKey && pct >= ACCOUNTED_PCT).map(([key]) => key));
}

/** Local day keys of a challenge up to and including today. */
export function challengeDaysSoFar(challenge: Pick<Challenge, "startDay">, now: Date): string[] {
  const todayKey = streakDayKey(now);
  const start = dayFromKey(challenge.startDay);
  return Array.from({ length: CHALLENGE_DAYS }, (_, i) => streakDayKey(addDays(start, i))).filter((key) => key <= todayKey);
}

export type Challenge = {
  id: string;
  kind: ChallengeKind;
  habitId: string | null;
  title: string;
  /** Days that must be done out of CHALLENGE_DAYS. */
  target: number;
  startDay: string;
  endDay: string;
  startedAt: Date;
  stopped: boolean;
};

export function challengeEndDay(startDay: string): string {
  return streakDayKey(addDays(dayFromKey(startDay), CHALLENGE_DAYS - 1));
}

/** Replay start / stop events into challenges, oldest first. */
export function challengesFromEvents(
  events: Array<{ type: string; at: Date; meta: unknown }>,
): Challenge[] {
  const byId = new Map<string, Challenge>();
  const ordered = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const event of ordered) {
    const id = metaField(event.meta, "id");
    if (typeof id !== "string" || !id) continue;
    if (event.type === CHALLENGE_STARTED_EVENT) {
      const rawKind = metaField(event.meta, "kind");
      const kind: ChallengeKind = rawKind === "habit" || rawKind === "accounted" ? rawKind : "app";
      const habitId = metaField(event.meta, "habitId");
      const title = metaField(event.meta, "title");
      const startDay = metaField(event.meta, "startDay");
      const target = Number(metaField(event.meta, "target"));
      if (typeof startDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(startDay)) continue;
      byId.set(id, {
        id,
        kind,
        habitId: kind === "habit" && typeof habitId === "string" ? habitId : null,
        title: typeof title === "string" && title ? title : "Show up",
        target: Number.isFinite(target)
          ? Math.min(CHALLENGE_DAYS, Math.max(1, Math.round(target)))
          : CHALLENGE_DAYS,
        startDay,
        endDay: challengeEndDay(startDay),
        startedAt: event.at,
        stopped: false,
      });
    } else if (event.type === CHALLENGE_STOPPED_EVENT) {
      const challenge = byId.get(id);
      if (challenge) challenge.stopped = true;
    }
  }
  return [...byId.values()].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
}

/** The challenge Today shows: running, or just finished. */
export function currentChallenge(challenges: Challenge[], now: Date): Challenge | null {
  const todayKey = streakDayKey(now);
  const showUntil = (c: Challenge) =>
    streakDayKey(addDays(dayFromKey(c.endDay), CHALLENGE_RESULT_DAYS));
  for (let i = challenges.length - 1; i >= 0; i -= 1) {
    const c = challenges[i]!;
    if (c.stopped) continue;
    if (c.startDay <= todayKey && todayKey <= showUntil(c)) return c;
  }
  return null;
}

export type ChallengeStatus = "running" | "won" | "ended";

export type ChallengeProgress = {
  challenge: Challenge;
  /** Done days inside the challenge's 7 days. */
  done: number;
  /** 1-based day of the challenge today (8+ once it's over). */
  dayNumber: number;
  daysLeft: number;
  doneToday: boolean;
  status: ChallengeStatus;
  /** The target can still be reached. */
  reachable: boolean;
  /** "Accounted" challenges: today's share so far (0 to 100). */
  todayPct: number | null;
  days: Array<{ key: string; state: "done" | "open" | "missed" | "future" }>;
};

export function challengeProgress(
  challenge: Challenge,
  doneDays: Set<string>,
  now: Date,
  todayPct: number | null = null,
): ChallengeProgress {
  const todayKey = streakDayKey(now);
  const start = dayFromKey(challenge.startDay);
  const days: ChallengeProgress["days"] = [];
  let done = 0;
  let futureOrToday = 0;
  for (let i = 0; i < CHALLENGE_DAYS; i += 1) {
    const key = streakDayKey(addDays(start, i));
    let state: ChallengeProgress["days"][number]["state"];
    if (doneDays.has(key)) {
      state = "done";
      done += 1;
    } else if (key === todayKey) {
      state = "open";
      futureOrToday += 1;
    } else if (key > todayKey) {
      state = "future";
      futureOrToday += 1;
    } else state = "missed";
    days.push({ key, state });
  }
  const over = todayKey > challenge.endDay;
  const dayNumber = Math.round((dayFromKey(todayKey).getTime() - start.getTime()) / 86_400_000) + 1;
  const status: ChallengeStatus =
    done >= challenge.target ? "won" : over ? "ended" : "running";
  return {
    challenge,
    done,
    dayNumber,
    daysLeft: over ? 0 : days.filter((d) => d.state === "future").length,
    doneToday: doneDays.has(todayKey),
    status,
    reachable: done + futureOrToday >= challenge.target,
    todayPct: over ? null : todayPct,
    days,
  };
}

function dayLabel(key: string): string {
  return dayFromKey(key).toLocaleDateString("en-US", { weekday: "short" });
}

/**
 * "Bed by 9 · 3 of 6 days · ends Wed". A miss never says failed: when the
 * target is out of reach the line just counts, and after the end it states
 * the result.
 */
export function challengeLine(progress: ChallengeProgress): string {
  const { challenge, done, status } = progress;
  const target = challenge.target === CHALLENGE_DAYS ? "7" : `${challenge.target}`;
  if (status === "won" && progress.dayNumber > CHALLENGE_DAYS) {
    return `${challenge.title}: done, ${done} of 7 days 🏆`;
  }
  if (status === "won") return `${challenge.title}: ${done} of ${target} days, done 🏆`;
  if (status === "ended") return `${challenge.title}: ${done} of 7 days kept`;
  const line = `${challenge.title} · ${done} of ${target} days · ends ${dayLabel(challenge.endDay)}`;
  return progress.todayPct === null ? line : `${line} · today ${progress.todayPct}% so far`;
}

/** Validate a new challenge's inputs. */
export function newChallenge(input: {
  id: string;
  kind: ChallengeKind;
  habitId?: string | null;
  title: string;
  target: number;
  now: Date;
}): { ok: true; meta: Record<string, unknown> } | { ok: false; error: string } {
  const title = input.title.trim().slice(0, 80);
  if (!title) return { ok: false, error: "Name the challenge." };
  if (input.kind === "habit" && !input.habitId) return { ok: false, error: "Pick a habit." };
  const target = Math.round(input.target);
  if (!Number.isFinite(target) || target < 3 || target > CHALLENGE_DAYS) {
    return { ok: false, error: "Pick 3 to 7 days." };
  }
  const startDay = streakDayKey(input.now);
  return {
    ok: true,
    meta: {
      id: input.id,
      kind: input.kind,
      habitId: input.kind === "habit" ? input.habitId : null,
      title,
      target,
      startDay,
      endDay: challengeEndDay(startDay),
    },
  };
}

// ── Our week (household) ───────────────────────────────────────────────────

export type SharedWeek = {
  partnerName: string;
  you: number;
  partner: number;
  both: number;
  days: Array<{ key: string; you: boolean; partner: boolean }>;
};

export function buildSharedWeek(input: {
  youDays: Set<string>;
  partnerDays: Set<string>;
  partnerName: string;
  now: Date;
}): SharedWeek {
  const monday = weekStartOf(input.now);
  const todayKey = streakDayKey(input.now);
  const days: SharedWeek["days"] = [];
  for (let i = 0; i < 7; i += 1) {
    const key = streakDayKey(addDays(monday, i));
    if (key > todayKey) break;
    days.push({ key, you: input.youDays.has(key), partner: input.partnerDays.has(key) });
  }
  return {
    partnerName: input.partnerName,
    you: days.filter((d) => d.you).length,
    partner: days.filter((d) => d.partner).length,
    both: days.filter((d) => d.you && d.partner).length,
    days,
  };
}

/** "Together 2 days this week · you 4 · Ana 3". */
export function sharedWeekLine(week: SharedWeek): string {
  const together =
    week.both === 0
      ? "No shared day yet this week"
      : `Together ${week.both} ${week.both === 1 ? "day" : "days"} this week`;
  return `${together} · you ${week.you} · ${week.partnerName} ${week.partner}`;
}
