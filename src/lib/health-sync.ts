// Apple Health from the iPhone app — pure rules that turn what the app reads
// from HealthKit into (1) daily totals for Health-linked habits, (2) the
// night's sleep window, and (3) workout / mindful blocks the hub offers to log
// as time with one tap ("Did these happen?"). The app sends raw-ish samples;
// every judgement lives here so it can be tested.
//
// No DB access — tested in tests/health-sync.test.ts. Orchestration:
// src/lib/health-confirmations.ts. Endpoint: /api/apple-health/app.

import type { HealthDay } from "@/lib/health-habits";

export type HealthInterval = { start: Date; end: Date };
export type HealthWorkout = HealthInterval & { type: string };
export type HealthDayTotal = { date: string; value: number };

export type AppHealthSync = {
  /** Asleep stages only (asleep / core / deep / REM), any order. */
  sleep: HealthInterval[];
  workouts: HealthWorkout[];
  mindful: HealthInterval[];
  /** Day buckets from the phone, keyed by the phone's local date. */
  steps: HealthDayTotal[];
  exerciseMinutes: HealthDayTotal[];
};

export type SleepNight = { start: Date; end: Date; asleepMinutes: number };

export type HealthBlockKind = "workout" | "mindful";

export type HealthBlock = {
  /** Stable id: "health:<kind>:<startMs>:<endMs>". */
  id: string;
  kind: HealthBlockKind;
  label: string;
  category: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
};

/** Stages further apart than this are separate sleeps (a nap, not the night). */
const SLEEP_GAP_MINUTES = 60;
/** Shorter than this isn't the night's sleep. */
const MIN_NIGHT_MINUTES = 3 * 60;
const MIN_WORKOUT_MINUTES = 10;
const MIN_MINDFUL_MINUTES = 5;
const MAX_BLOCK_MINUTES = 6 * 60;

const HEALTH_PREFIX = "health:";

const minutesBetween = (start: Date, end: Date) =>
  Math.round((end.getTime() - start.getTime()) / 60000);

export function isHealthBlockId(id: string): boolean {
  return id.startsWith(HEALTH_PREFIX);
}

export function healthBlockId(kind: HealthBlockKind, start: Date, end: Date): string {
  return `${HEALTH_PREFIX}${kind}:${start.getTime()}:${end.getTime()}`;
}

/**
 * Nights from asleep stages: stages within an hour of each other merge into
 * one sleep, and only sleeps of 3h+ count. The window runs from the first
 * asleep stage to the last; `asleepMinutes` leaves out awake gaps.
 */
export function sleepNights(stages: HealthInterval[]): SleepNight[] {
  const ordered = stages
    .filter((stage) => stage.end > stage.start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const nights: SleepNight[] = [];
  let current: { start: Date; end: Date; asleepMs: number } | null = null;
  let lastEndMs = 0;

  const flush = () => {
    if (current && minutesBetween(current.start, current.end) >= MIN_NIGHT_MINUTES) {
      nights.push({
        start: current.start,
        end: current.end,
        asleepMinutes: Math.round(current.asleepMs / 60000),
      });
    }
    current = null;
  };

  for (const stage of ordered) {
    const startMs = stage.start.getTime();
    const endMs = stage.end.getTime();
    if (current && startMs - current.end.getTime() <= SLEEP_GAP_MINUTES * 60000) {
      // Overlapping stages (two sources) must not double count.
      const from = Math.max(startMs, lastEndMs);
      if (endMs > from) current.asleepMs += endMs - from;
      if (endMs > current.end.getTime()) current.end = stage.end;
    } else {
      flush();
      current = { start: stage.start, end: stage.end, asleepMs: endMs - startMs };
    }
    lastEndMs = Math.max(lastEndMs, endMs);
  }
  flush();
  return nights;
}

/** "traditionalStrengthTraining" → "Strength training", "running" → "Run". */
export function workoutLabel(type: string): string {
  const known: Record<string, string> = {
    running: "Run",
    runningTreadmill: "Treadmill run",
    walking: "Walk",
    hiking: "Hike",
    cycling: "Bike ride",
    bikingStationary: "Indoor bike",
    swimming: "Swim",
    swimmingPool: "Swim",
    swimmingOpenWater: "Swim",
    yoga: "Yoga",
    traditionalStrengthTraining: "Strength training",
    functionalStrengthTraining: "Strength training",
    strengthTraining: "Strength training",
    weightlifting: "Weightlifting",
    highIntensityIntervalTraining: "HIIT",
    coreTraining: "Core training",
    flexibility: "Stretching",
    stretching: "Stretching",
    mindAndBody: "Mind and body",
    other: "Workout",
  };
  const named = known[type];
  if (named) return named;
  const words = type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Workout";
}

/** Workouts and mindful sessions worth offering as time. */
export function healthBlocks(input: Pick<AppHealthSync, "workouts" | "mindful">): HealthBlock[] {
  const blocks: HealthBlock[] = [];
  const push = (kind: HealthBlockKind, label: string, category: string, item: HealthInterval, min: number) => {
    const minutes = minutesBetween(item.start, item.end);
    if (minutes < min || minutes > MAX_BLOCK_MINUTES) return;
    blocks.push({
      id: healthBlockId(kind, item.start, item.end),
      kind,
      label,
      category,
      startsAt: item.start,
      endsAt: item.end,
      minutes,
    });
  };
  for (const workout of input.workouts) {
    const label = workoutLabel(workout.type);
    const category = /stretch|mind and body/i.test(label) ? "self-care" : "exercise";
    push("workout", label, category, workout, MIN_WORKOUT_MINUTES);
  }
  for (const session of input.mindful) push("mindful", "Meditation", "self-care", session, MIN_MINDFUL_MINUTES);
  // Two sources can report the same session: keep one per id.
  const unique = new Map(blocks.map((block) => [block.id, block]));
  return [...unique.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/**
 * Daily totals for Health-linked habits, by date. Steps and exercise minutes
 * come as the phone's day buckets; workouts and mindful minutes are counted on
 * the day they started; a night's sleep counts on the day you woke up.
 * `toDayKey` turns a time into the owner's local date (server TZ is pinned).
 */
export function healthDays(
  input: AppHealthSync,
  toDayKey: (date: Date) => string,
): Map<string, HealthDay> {
  const days = new Map<string, HealthDay>();
  const day = (key: string) => {
    let value = days.get(key);
    if (!value) {
      value = {};
      days.set(key, value);
    }
    return value;
  };
  const add = (key: string, metric: keyof HealthDay, amount: number) => {
    const target = day(key);
    target[metric] = (target[metric] ?? 0) + amount;
  };

  for (const total of input.steps) day(total.date).steps = Math.round(total.value);
  for (const total of input.exerciseMinutes) day(total.date).exerciseMinutes = Math.round(total.value);
  for (const block of healthBlocks(input)) {
    if (block.kind === "workout") add(toDayKey(block.startsAt), "workouts", 1);
  }
  for (const session of input.mindful) {
    const minutes = minutesBetween(session.start, session.end);
    if (minutes > 0) add(toDayKey(session.start), "mindfulMinutes", minutes);
  }
  for (const night of sleepNights(input.sleep)) {
    // Several sleeps ending the same day (a broken night): keep the longest.
    const target = day(toDayKey(night.end));
    const hours = Math.round((night.asleepMinutes / 60) * 10) / 10;
    target.sleepHours = Math.max(target.sleepHours ?? 0, hours);
  }
  return days;
}

function overlapMs(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Blocks still worth asking about: ended since `since`, not answered, and not
 * already half covered by tracked time (you timed the workout yourself).
 */
export function pendingHealthBlocks(input: {
  blocks: HealthBlock[];
  entries: Array<{ startedAt: Date; endedAt: Date | null }>;
  answeredIds: Set<string>;
  now: Date;
  since: Date;
  limit?: number;
}): HealthBlock[] {
  const nowMs = input.now.getTime();
  const sinceMs = input.since.getTime();
  const out = input.blocks.filter((block) => {
    if (input.answeredIds.has(block.id)) return false;
    const start = block.startsAt.getTime();
    const end = block.endsAt.getTime();
    if (end > nowMs || end < sinceMs) return false;
    let covered = 0;
    for (const entry of input.entries) {
      covered += overlapMs(start, end, entry.startedAt.getTime(), (entry.endedAt ?? input.now).getTime());
    }
    return covered < (end - start) / 2;
  });
  out.sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime());
  return input.limit ? out.slice(0, input.limit) : out;
}

// ── What the phone sent, kept for reading back ──────────────────────────────
// Steps, exercise minutes and the night's asleep minutes aren't stored in a
// table: a sync records them in one `health.totals_synced` event (at most
// every few hours), and reads fold the newest value per day back out. That
// event is also the only "the phone synced at …" marker there is.

export type HealthTotalsDay = {
  date: string;
  steps: number | null;
  exerciseMinutes: number | null;
};
export type HealthNightTotals = { start: string; end: string; asleepMinutes: number };
export type HealthTotalsMeta = { days: HealthTotalsDay[]; nights: HealthNightTotals[] };

/** Don't write a totals event more often than this, unless a new day or night shows up. */
export const TOTALS_MIN_GAP_MS = 3 * 60 * 60 * 1000;

/** Day totals and nights from one sync, in the shape stored on the event. */
export function healthTotals(input: AppHealthSync): HealthTotalsMeta {
  const days = new Map<string, HealthTotalsDay>();
  const day = (date: string) => {
    let entry = days.get(date);
    if (!entry) {
      entry = { date, steps: null, exerciseMinutes: null };
      days.set(date, entry);
    }
    return entry;
  };
  for (const total of input.steps) day(total.date).steps = Math.round(total.value);
  for (const total of input.exerciseMinutes) {
    day(total.date).exerciseMinutes = Math.round(total.value);
  }
  return {
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    nights: sleepNights(input.sleep).map((night) => ({
      start: night.start.toISOString(),
      end: night.end.toISOString(),
      asleepMinutes: night.asleepMinutes,
    })),
  };
}

/** Tolerant read of a stored totals event. */
export function readHealthTotalsMeta(meta: unknown): HealthTotalsMeta {
  const raw = (meta ?? {}) as { days?: unknown; nights?: unknown };
  const days: HealthTotalsDay[] = [];
  for (const item of Array.isArray(raw.days) ? raw.days : []) {
    const day = item as Partial<HealthTotalsDay> | null;
    if (!day || typeof day.date !== "string") continue;
    days.push({
      date: day.date,
      steps: typeof day.steps === "number" ? day.steps : null,
      exerciseMinutes: typeof day.exerciseMinutes === "number" ? day.exerciseMinutes : null,
    });
  }
  const nights: HealthNightTotals[] = [];
  for (const item of Array.isArray(raw.nights) ? raw.nights : []) {
    const night = item as Partial<HealthNightTotals> | null;
    if (!night || typeof night.start !== "string" || typeof night.end !== "string") continue;
    if (typeof night.asleepMinutes !== "number") continue;
    nights.push({ start: night.start, end: night.end, asleepMinutes: night.asleepMinutes });
  }
  return { days, nights };
}

/**
 * Whether this sync is worth a totals event: the first one, one after a quiet
 * few hours, or one that brings a day or a night the last event didn't have.
 */
export function shouldRecordTotals(input: {
  last: { at: Date; meta: HealthTotalsMeta } | null;
  next: HealthTotalsMeta;
  now: Date;
}): boolean {
  if (input.next.days.length === 0 && input.next.nights.length === 0) return false;
  if (!input.last) return true;
  if (input.now.getTime() - input.last.at.getTime() >= TOTALS_MIN_GAP_MS) return true;
  const knownDays = new Set(input.last.meta.days.map((day) => day.date));
  if (input.next.days.some((day) => !knownDays.has(day.date))) return true;
  const knownNights = new Set(input.last.meta.nights.map((night) => night.start));
  return input.next.nights.some((night) => !knownNights.has(night.start));
}

/** One day's totals from stored events (any order): the newest event that has the day wins. */
export function totalsForDay(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
  date: string,
): HealthTotalsDay | null {
  const newestFirst = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const event of newestFirst) {
    const day = event.meta.days.find((candidate) => candidate.date === date);
    if (day) return day;
  }
  return null;
}

/** Asleep minutes Health reported for a sleep that ended at `endedAt` (within 2 minutes). */
export function asleepMinutesFor(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
  endedAt: Date,
): number | null {
  const newestFirst = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const event of newestFirst) {
    for (const night of event.meta.nights) {
      if (Math.abs(new Date(night.end).getTime() - endedAt.getTime()) <= 2 * 60000) {
        return night.asleepMinutes;
      }
    }
  }
  return null;
}
