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
/** Which kind of sleep a stage is; "asleep" when the source doesn't say. */
export type SleepStageKind = "deep" | "rem" | "core" | "asleep";
export type HealthSleepStage = HealthInterval & { stage?: SleepStageKind };
export type HealthWorkout = HealthInterval & {
  type: string;
  /** Active kilocalories the workout app recorded, when it did. */
  energyKcal?: number | null;
  distanceMeters?: number | null;
};
export type HealthDayTotal = { date: string; value: number };

/**
 * Day measures the Health page shows beyond steps and exercise minutes. Each
 * is optional: the phone only sends them once the person allowed them
 * (asked from the Health page), and a source may not record them at all.
 */
export const EXTRA_DAY_MEASURES = [
  "activeCalories",
  "restingCalories",
  "distanceMeters",
  "flights",
  "restingHeartRate",
  "respiratoryRate",
  "hrvMs",
  "weightKg",
  // Only from a food app that writes to Apple Health, asked for on its own.
  "foodCalories",
  "waterMl",
] as const;
export type ExtraDayMeasure = (typeof EXTRA_DAY_MEASURES)[number];

export type AppHealthSync = {
  /** Asleep stages only (asleep / core / deep / REM), any order. */
  sleep: HealthSleepStage[];
  workouts: HealthWorkout[];
  mindful: HealthInterval[];
  /** Day buckets from the phone, keyed by the phone's local date. */
  steps: HealthDayTotal[];
  exerciseMinutes: HealthDayTotal[];
} & Partial<Record<ExtraDayMeasure, HealthDayTotal[]>>;

export type SleepStageMinutes = { deep: number; rem: number; core: number };
export type SleepNight = {
  start: Date;
  end: Date;
  asleepMinutes: number;
  /** Minutes per stage, when the source labels stages (Oura, Apple Watch). */
  stages: SleepStageMinutes | null;
};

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
  energyKcal?: number | null;
  distanceMeters?: number | null;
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
export function sleepNights(stages: HealthSleepStage[]): SleepNight[] {
  const ordered = stages
    .filter((stage) => stage.end > stage.start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const nights: SleepNight[] = [];
  type Current = { start: Date; end: Date; asleepMs: number; stageMs: SleepStageMinutes; labelled: boolean };
  let current: Current | null = null;
  let lastEndMs = 0;

  const flush = () => {
    if (current && minutesBetween(current.start, current.end) >= MIN_NIGHT_MINUTES) {
      const toMinutes = (ms: number) => Math.round(ms / 60000);
      nights.push({
        start: current.start,
        end: current.end,
        asleepMinutes: toMinutes(current.asleepMs),
        stages: current.labelled
          ? {
              deep: toMinutes(current.stageMs.deep),
              rem: toMinutes(current.stageMs.rem),
              core: toMinutes(current.stageMs.core),
            }
          : null,
      });
    }
    current = null;
  };

  // Stage minutes are counted over labelled stages only, so a phone's plain
  // "asleep" span lying over a ring's stages doesn't hide them.
  let lastLabelledEndMs = 0;
  const addStage = (target: Current, stage: HealthSleepStage, ms: number) => {
    if (ms > 0) target.asleepMs += ms;
    if (stage.stage === "deep" || stage.stage === "rem" || stage.stage === "core") {
      const from = Math.max(stage.start.getTime(), lastLabelledEndMs);
      const labelledMs = stage.end.getTime() - from;
      if (labelledMs > 0) target.stageMs[stage.stage] += labelledMs;
      lastLabelledEndMs = Math.max(lastLabelledEndMs, stage.end.getTime());
      target.labelled = true;
    }
  };

  for (const stage of ordered) {
    const startMs = stage.start.getTime();
    const endMs = stage.end.getTime();
    if (current && startMs - current.end.getTime() <= SLEEP_GAP_MINUTES * 60000) {
      // Overlapping stages (two sources) must not double count.
      const from = Math.max(startMs, lastEndMs);
      addStage(current, stage, endMs - from);
      if (endMs > current.end.getTime()) current.end = stage.end;
    } else {
      flush();
      current = {
        start: stage.start,
        end: stage.end,
        asleepMs: 0,
        stageMs: { deep: 0, rem: 0, core: 0 },
        labelled: false,
      };
      addStage(current, stage, endMs - startMs);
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
  const push = (
    kind: HealthBlockKind,
    label: string,
    category: string,
    item: HealthInterval & { energyKcal?: number | null; distanceMeters?: number | null },
    min: number,
  ) => {
    const minutes = minutesBetween(item.start, item.end);
    if (minutes < min || minutes > MAX_BLOCK_MINUTES) return;
    const block: HealthBlock = {
      id: healthBlockId(kind, item.start, item.end),
      kind,
      label,
      category,
      startsAt: item.start,
      endsAt: item.end,
      minutes,
    };
    if (typeof item.energyKcal === "number" && item.energyKcal > 0) block.energyKcal = Math.round(item.energyKcal);
    if (typeof item.distanceMeters === "number" && item.distanceMeters > 0) {
      block.distanceMeters = Math.round(item.distanceMeters);
    }
    blocks.push(block);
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
} & Partial<Record<ExtraDayMeasure, number | null>>;
export type HealthNightTotals = {
  start: string;
  end: string;
  asleepMinutes: number;
  stages?: SleepStageMinutes | null;
};
export type HealthTotalsMeta = { days: HealthTotalsDay[]; nights: HealthNightTotals[] };

/** Don't write a totals event more often than this, unless something new shows up. */
export const TOTALS_MIN_GAP_MS = 60 * 60 * 1000;

/** Measures where 0 can be true: a day at home really can hold no flights. */
const ZERO_IS_REAL = new Set<ExtraDayMeasure>(["distanceMeters", "flights"]);

/** Rounding per measure: heart numbers keep a decimal, weight two. */
function roundMeasure(measure: ExtraDayMeasure, value: number): number {
  if (measure === "weightKg") return Math.round(value * 100) / 100;
  if (measure === "restingHeartRate" || measure === "respiratoryRate" || measure === "hrvMs") {
    return Math.round(value * 10) / 10;
  }
  return Math.round(value);
}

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
  for (const measure of EXTRA_DAY_MEASURES) {
    for (const total of input[measure] ?? []) {
      // A zero heart rate, weight or calorie count is a missing reading, not a value.
      if (!Number.isFinite(total.value) || total.value < 0) continue;
      if (total.value === 0 && !ZERO_IS_REAL.has(measure)) continue;
      day(total.date)[measure] = roundMeasure(measure, total.value);
    }
  }
  return {
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    nights: sleepNights(input.sleep).map((night) => {
      const stored: HealthNightTotals = {
        start: night.start.toISOString(),
        end: night.end.toISOString(),
        asleepMinutes: night.asleepMinutes,
      };
      if (night.stages) stored.stages = night.stages;
      return stored;
    }),
  };
}

const numberOrNull = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Tolerant read of a stored totals event. */
export function readHealthTotalsMeta(meta: unknown): HealthTotalsMeta {
  const raw = (meta ?? {}) as { days?: unknown; nights?: unknown };
  const days: HealthTotalsDay[] = [];
  for (const item of Array.isArray(raw.days) ? raw.days : []) {
    const day = item as Record<string, unknown> | null;
    if (!day || typeof day.date !== "string") continue;
    const read: HealthTotalsDay = {
      date: day.date,
      steps: numberOrNull(day.steps),
      exerciseMinutes: numberOrNull(day.exerciseMinutes),
    };
    for (const measure of EXTRA_DAY_MEASURES) {
      const value = numberOrNull(day[measure]);
      // Older events kept zeros the phone sent before the day's first reading.
      if (value !== null && (value !== 0 || ZERO_IS_REAL.has(measure))) read[measure] = value;
    }
    days.push(read);
  }
  const nights: HealthNightTotals[] = [];
  for (const item of Array.isArray(raw.nights) ? raw.nights : []) {
    const night = item as (Partial<HealthNightTotals> & { stages?: unknown }) | null;
    if (!night || typeof night.start !== "string" || typeof night.end !== "string") continue;
    if (typeof night.asleepMinutes !== "number") continue;
    const read: HealthNightTotals = { start: night.start, end: night.end, asleepMinutes: night.asleepMinutes };
    const stages = night.stages as Partial<SleepStageMinutes> | null | undefined;
    if (stages && typeof stages === "object") {
      read.stages = {
        deep: numberOrNull(stages.deep) ?? 0,
        rem: numberOrNull(stages.rem) ?? 0,
        core: numberOrNull(stages.core) ?? 0,
      };
    }
    nights.push(read);
  }
  return { days, nights };
}

const DAY_FIELDS = ["steps", "exerciseMinutes", ...EXTRA_DAY_MEASURES] as const;
type DayField = (typeof DAY_FIELDS)[number];

const hasValue = (day: HealthTotalsDay, field: DayField) =>
  day[field] !== null && day[field] !== undefined;

/**
 * Whether this sync is worth a totals event: the first one, one after a quiet
 * hour, or one that brings a day, a night or a measure the last event didn't
 * have (the first sync after new measures are allowed).
 */
export function shouldRecordTotals(input: {
  last: { at: Date; meta: HealthTotalsMeta } | null;
  next: HealthTotalsMeta;
  now: Date;
}): boolean {
  if (input.next.days.length === 0 && input.next.nights.length === 0) return false;
  if (!input.last) return true;
  if (input.now.getTime() - input.last.at.getTime() >= TOTALS_MIN_GAP_MS) return true;
  const knownDays = new Map(input.last.meta.days.map((day) => [day.date, day]));
  for (const day of input.next.days) {
    const known = knownDays.get(day.date);
    if (!known) return true;
    if (DAY_FIELDS.some((field) => hasValue(day, field) && !hasValue(known, field))) return true;
  }
  const knownNights = new Set(input.last.meta.nights.map((night) => night.start));
  return input.next.nights.some((night) => !knownNights.has(night.start));
}

/**
 * Every day's totals from stored events (any order). For each measure the
 * newest event that has a value wins, so a later sync that lacks a measure
 * never blanks one an earlier sync sent.
 */
export function foldTotalsDays(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
): Map<string, HealthTotalsDay> {
  const newestFirst = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  const out = new Map<string, HealthTotalsDay>();
  for (const event of newestFirst) {
    for (const day of event.meta.days) {
      let target = out.get(day.date);
      if (!target) {
        target = { date: day.date, steps: null, exerciseMinutes: null };
        out.set(day.date, target);
      }
      for (const field of DAY_FIELDS) {
        if (!hasValue(target, field) && hasValue(day, field)) target[field] = day[field] ?? null;
      }
    }
  }
  return out;
}

/** Every night from stored events, keyed by its start; the newest event's copy wins. */
export function foldTotalsNights(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
): HealthNightTotals[] {
  const newestFirst = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  const out = new Map<string, HealthNightTotals>();
  for (const event of newestFirst) {
    for (const night of event.meta.nights) {
      if (!out.has(night.start)) out.set(night.start, night);
    }
  }
  return [...out.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** One day's totals from stored events (any order), measure by measure. */
export function totalsForDay(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
  date: string,
): HealthTotalsDay | null {
  return foldTotalsDays(events).get(date) ?? null;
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

/** Stage minutes Health reported for a sleep that ended at `endedAt` (within 2 minutes). */
export function stagesFor(
  events: Array<{ at: Date; meta: HealthTotalsMeta }>,
  endedAt: Date,
): SleepStageMinutes | null {
  const newestFirst = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const event of newestFirst) {
    for (const night of event.meta.nights) {
      if (Math.abs(new Date(night.end).getTime() - endedAt.getTime()) <= 2 * 60000) {
        return night.stages ?? null;
      }
    }
  }
  return null;
}
