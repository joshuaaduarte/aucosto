// The Health page's numbers: nights, day measures, sessions and weight over a
// window, each compared with the person's own usual. Pure (no DB); tested in
// tests/health-trends.test.ts. Loader: src/lib/health-history.ts.
//
// Rules of tone, from the plan (Josh, 2026-12-14): facts and trends, no
// guilt. Nothing here says "missed" or "bad"; a comparison is only ever with
// the person's own usual, and words stay neutral ("above your usual").

import type { HealthNightTotals, HealthTotalsDay, SleepStageMinutes } from "@/lib/health-sync";

export const HEALTH_RANGES = [7, 30, 90] as const;
export type HealthRange = (typeof HEALTH_RANGES)[number];

export function parseHealthRange(value: string | string[] | undefined): HealthRange {
  const raw = Array.isArray(value) ? value[0] : value;
  const days = Number(raw);
  return (HEALTH_RANGES as readonly number[]).includes(days) ? (days as HealthRange) : 30;
}

/** "YYYY-MM-DD" of a date in the server's (pinned) local time. */
export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "YYYY-MM-DD" → that local date at noon (`dayOffset` days later). */
export function dayKeyDate(key: string, dayOffset = 0, hour = 12): Date {
  const [y = 1970, m = 1, d = 1] = key.split("-").map(Number);
  return new Date(y, m - 1, d + dayOffset, hour);
}

/** The `days` local date keys ending at `endKey`, oldest first. */
export function dayKeysEnding(endKey: string, days: number): string[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    keys.push(localDayKey(dayKeyDate(endKey, -offset)));
  }
  return keys;
}

export function average(values: Array<number | null | undefined>): number | null {
  const real = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (real.length === 0) return null;
  return real.reduce((sum, value) => sum + value, 0) / real.length;
}

// ── Nights ──────────────────────────────────────────────────────────────────

export type HealthNight = {
  /** The local date you woke up on: a night belongs to its morning. */
  date: string;
  bedAt: Date;
  wakeAt: Date;
  inBedMinutes: number;
  /** Minutes asleep as Apple Health scored them; null for a hand-logged sleep. */
  asleepMinutes: number | null;
  stages: SleepStageMinutes | null;
  /** estimate = read from the phone going quiet (src/lib/device-activity.ts). */
  source: "apple_health" | "logged" | "estimate";
};

/**
 * One night per wake date. Apple Health nights come first (they carry minutes
 * asleep); a hand-logged sleep fills a morning Health didn't report, and the
 * phone's quiet stretch fills one nobody reported. Several sleeps ending the
 * same morning: the longest stands for the night.
 */
export function mergeNights(input: {
  healthNights: HealthNightTotals[];
  sleepSessions: Array<{ startedAt: Date; endedAt: Date | null }>;
  estimates?: Array<{ start: Date; end: Date; asleepMinutes: number }>;
}): HealthNight[] {
  const byDate = new Map<string, HealthNight>();
  const consider = (night: HealthNight) => {
    const current = byDate.get(night.date);
    if (!current) {
      byDate.set(night.date, night);
      return;
    }
    // Health beats a hand log for the same morning; otherwise the longer one.
    if (current.source === "logged" && night.source === "apple_health") {
      byDate.set(night.date, night);
    } else if (current.source === night.source && night.inBedMinutes > current.inBedMinutes) {
      byDate.set(night.date, night);
    }
  };
  for (const night of input.healthNights) {
    const bedAt = new Date(night.start);
    const wakeAt = new Date(night.end);
    if (Number.isNaN(bedAt.getTime()) || Number.isNaN(wakeAt.getTime())) continue;
    consider({
      date: localDayKey(wakeAt),
      bedAt,
      wakeAt,
      inBedMinutes: Math.round((wakeAt.getTime() - bedAt.getTime()) / 60000),
      asleepMinutes: night.asleepMinutes,
      stages: night.stages ?? null,
      source: "apple_health",
    });
  }
  for (const session of input.sleepSessions) {
    if (!session.endedAt) continue;
    const minutes = Math.round((session.endedAt.getTime() - session.startedAt.getTime()) / 60000);
    // Naps and slips of the thumb aren't the night.
    if (minutes < 180 || minutes > 16 * 60) continue;
    const date = localDayKey(session.endedAt);
    const health = byDate.get(date);
    // A sleep session saved from Health is the same night: keep Health's copy.
    if (health?.source === "apple_health") continue;
    consider({
      date,
      bedAt: session.startedAt,
      wakeAt: session.endedAt,
      inBedMinutes: minutes,
      asleepMinutes: null,
      stages: null,
      source: "logged",
    });
  }
  for (const estimate of input.estimates ?? []) {
    const date = localDayKey(estimate.end);
    if (byDate.has(date)) continue;
    byDate.set(date, {
      date,
      bedAt: estimate.start,
      wakeAt: estimate.end,
      inBedMinutes: Math.round((estimate.end.getTime() - estimate.start.getTime()) / 60000),
      asleepMinutes: estimate.asleepMinutes,
      stages: null,
      source: "estimate",
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Minutes of the night that count: asleep when known, else time in bed. */
export function nightMinutes(night: HealthNight): number {
  return night.asleepMinutes ?? night.inBedMinutes;
}

/**
 * Minutes after noon for a clock time, so 11 PM (660) and 1 AM (780) average
 * to midnight (720) instead of noon. Bedtimes and wake times both use it.
 */
export function minutesAfterNoon(date: Date): number {
  const minutes = date.getHours() * 60 + date.getMinutes();
  return (minutes - 12 * 60 + 24 * 60) % (24 * 60);
}

/** Average clock time of several moments, as minutes after midnight (0–1439). */
export function averageClock(dates: Date[]): number | null {
  if (dates.length === 0) return null;
  const mean = dates.reduce((sum, date) => sum + minutesAfterNoon(date), 0) / dates.length;
  return Math.round(mean + 12 * 60) % (24 * 60);
}

/** 1290 → "9:30 PM". */
export function formatClock(minutesAfterMidnight: number): string {
  const total = ((Math.round(minutesAfterMidnight) % 1440) + 1440) % 1440;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** 452 → "7h 32m"; 45 → "45m". */
export function formatDuration(minutes: number): string {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** Signed clock gap in minutes: how far `actual` sits after `target` (wraps at midnight). */
export function clockGap(actual: number, target: number): number {
  let gap = actual - target;
  if (gap > 720) gap -= 1440;
  if (gap < -720) gap += 1440;
  return gap;
}

export type SleepSummary = {
  nights: number;
  averageMinutes: number | null;
  /** Average bedtime / wake time, minutes after midnight. */
  bedtime: number | null;
  wake: number | null;
  /** Nights in bed by the target bedtime (within 15 minutes after it). */
  onTimeBed: number;
  /** Mornings up by the target wake time (within 15 minutes after it). */
  onTimeWake: number;
};

export function summarizeSleep(
  nights: HealthNight[],
  targets: { bedtime: number; wake: number },
): SleepSummary {
  const bedClocks = nights.map((night) => night.bedAt);
  const wakeClocks = nights.map((night) => night.wakeAt);
  const clock = (date: Date) => date.getHours() * 60 + date.getMinutes();
  return {
    nights: nights.length,
    averageMinutes: average(nights.map(nightMinutes)),
    bedtime: averageClock(bedClocks),
    wake: averageClock(wakeClocks),
    onTimeBed: bedClocks.filter((date) => clockGap(clock(date), targets.bedtime) <= 15).length,
    onTimeWake: wakeClocks.filter((date) => clockGap(clock(date), targets.wake) <= 15).length,
  };
}

// ── Day measures ────────────────────────────────────────────────────────────

export type DayMeasure =
  | "steps"
  | "activeCalories"
  | "restingCalories"
  | "distanceMeters"
  | "flights"
  | "restingHeartRate"
  | "respiratoryRate"
  | "hrvMs"
  | "foodCalories";

/** One measure over the window's dates; null where the phone sent nothing. */
export function measureSeries(
  days: Map<string, HealthTotalsDay>,
  keys: string[],
  measure: DayMeasure,
): Array<{ date: string; value: number | null }> {
  return keys.map((date) => {
    const value = days.get(date)?.[measure];
    return { date, value: typeof value === "number" ? value : null };
  });
}

/**
 * Your usual for a measure: the average of the 28 days before `todayKey`
 * (today is still filling up). Needs 5 days with a value, else null.
 */
export function usualFor(
  days: Map<string, HealthTotalsDay>,
  todayKey: string,
  measure: DayMeasure,
  window = 28,
): number | null {
  const keys = dayKeysEnding(todayKey, window + 1).slice(0, -1);
  const values = measureSeries(days, keys, measure)
    .map((point) => point.value)
    .filter((value): value is number => value !== null);
  if (values.length < 5) return null;
  return average(values);
}

/**
 * A neutral word on how a number sits against the usual: within 10% is
 * "about your usual"; otherwise "N% above / below your usual".
 */
export function versusUsual(value: number | null, usual: number | null): string | null {
  if (value === null || usual === null || usual <= 0) return null;
  const ratio = value / usual - 1;
  if (Math.abs(ratio) < 0.1) return "about your usual";
  const percent = Math.round(Math.abs(ratio) * 100);
  return `${percent}% ${ratio > 0 ? "above" : "below"} your usual`;
}

// ── Weight ──────────────────────────────────────────────────────────────────

export const KG_PER_LB = 0.45359237;
export const kgToLb = (kg: number) => kg / KG_PER_LB;
export const lbToKg = (lb: number) => lb * KG_PER_LB;

export type WeightPoint = { date: string; kg: number };

/** Newest reading per day from Health days and hand logs; a hand log wins its day. */
export function weightReadings(input: {
  days: Map<string, HealthTotalsDay>;
  logs: Array<{ at: Date; kg: number }>;
}): WeightPoint[] {
  const byDate = new Map<string, number>();
  for (const [date, day] of input.days) {
    if (typeof day.weightKg === "number" && day.weightKg > 0) byDate.set(date, day.weightKg);
  }
  const logs = [...input.logs].sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const log of logs) byDate.set(localDayKey(log.at), log.kg);
  return [...byDate.entries()]
    .map(([date, kg]) => ({ date, kg }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The 7-day average at each reading: the mean of readings in the 7 days
 * ending that date. One salty dinner moves a single reading, not the line.
 */
export function weightAverages(points: WeightPoint[]): Array<WeightPoint & { averageKg: number }> {
  return points.map((point) => {
    const window = new Set(dayKeysEnding(point.date, 7));
    const inWindow = points.filter((other) => window.has(other.date)).map((other) => other.kg);
    return { ...point, averageKg: average(inWindow) ?? point.kg };
  });
}

export type WeightSummary = {
  latestKg: number;
  latestDate: string;
  averageKg: number;
  /** Change in the 7-day average across the window; null with one reading. */
  changeKg: number | null;
  readings: number;
};

export function summarizeWeight(points: WeightPoint[], windowKeys: string[]): WeightSummary | null {
  const inWindow = new Set(windowKeys);
  const averaged = weightAverages(points).filter((point) => inWindow.has(point.date));
  if (averaged.length === 0) return null;
  const first = averaged[0];
  const last = averaged[averaged.length - 1];
  if (!first || !last) return null;
  return {
    latestKg: last.kg,
    latestDate: last.date,
    averageKg: last.averageKg,
    changeKg: averaged.length > 1 ? last.averageKg - first.averageKg : null,
    readings: averaged.length,
  };
}

// ── Sessions ────────────────────────────────────────────────────────────────

export type SessionGroup = "walk" | "strength" | "mobility" | "cardio" | "other";

export const SESSION_GROUP_LABELS: Record<SessionGroup, string> = {
  walk: "Walks",
  strength: "Strength",
  mobility: "Mobility",
  cardio: "Runs and cardio",
  other: "Other",
};

/** Groups follow the training plan: walking, strength, hip mobility, then running. */
export function sessionGroup(label: string): SessionGroup {
  const text = label.toLowerCase();
  if (/walk|hike/.test(text)) return "walk";
  if (/strength|weight|lift|gym|core|dumbbell|kettlebell|squat|push.?up/.test(text)) return "strength";
  if (/stretch|mobility|yoga|pilates|hip|flexib|mind and body|foam/.test(text)) return "mobility";
  if (/run|jog|bike|cycl|swim|row|hiit|elliptical|cardio|stair/.test(text)) return "cardio";
  return "other";
}

export type HealthSession = {
  id: string;
  label: string;
  group: SessionGroup;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
  energyKcal: number | null;
  distanceMeters: number | null;
  /** apple_health = from the phone; timed = a time entry you tracked in Aucosto. */
  source: "apple_health" | "timed";
  /** For a Health workout: whether it's already a time entry. */
  logged: boolean;
};

const MOVEMENT_LABEL = /walk|run|jog|hike|gym|lift|strength|workout|exercise|stretch|mobility|yoga|pilates|bike|cycl|swim|row|hiit|core/i;

/** A tracked time entry counts as a session when it's exercise, or clearly named as movement. */
export function isMovementEntry(entry: { label: string; category: string | null }): boolean {
  if (entry.category === "exercise") return true;
  return MOVEMENT_LABEL.test(entry.label);
}

/**
 * Workouts from Health and movement you timed yourself, as one list. A
 * Health workout that a time entry covers by half or more is the same
 * session: the time entry stays (with Health's calories and distance) and
 * the Health copy goes.
 */
export function mergeSessions(input: {
  workouts: Array<{
    id: string;
    label: string;
    startsAt: Date;
    endsAt: Date;
    minutes: number;
    energyKcal?: number | null;
    distanceMeters?: number | null;
    logged: boolean;
  }>;
  entries: Array<{ id: string; label: string; category: string | null; startedAt: Date; endedAt: Date | null }>;
}): HealthSession[] {
  const sessions: HealthSession[] = [];
  const timed = input.entries
    .filter((entry): entry is typeof entry & { endedAt: Date } => entry.endedAt !== null)
    .filter((entry) => isMovementEntry(entry))
    .map((entry) => ({
      id: `entry:${entry.id}`,
      label: entry.label,
      group: sessionGroup(entry.label),
      startsAt: entry.startedAt,
      endsAt: entry.endedAt,
      minutes: Math.round((entry.endedAt.getTime() - entry.startedAt.getTime()) / 60000),
      energyKcal: null as number | null,
      distanceMeters: null as number | null,
      source: "timed" as const,
      logged: true,
    }))
    .filter((session) => session.minutes >= 5);

  for (const workout of input.workouts) {
    const start = workout.startsAt.getTime();
    const end = workout.endsAt.getTime();
    const twin = timed.find((session) => {
      const overlap = Math.min(end, session.endsAt.getTime()) - Math.max(start, session.startsAt.getTime());
      return overlap >= (end - start) / 2;
    });
    if (twin) {
      twin.energyKcal = twin.energyKcal ?? workout.energyKcal ?? null;
      twin.distanceMeters = twin.distanceMeters ?? workout.distanceMeters ?? null;
      continue;
    }
    // Two apps can record the same workout (Strava and Oura): keep one, with
    // whatever calories and distance either of them has.
    const same = sessions.find((session) => {
      const overlap = Math.min(end, session.endsAt.getTime()) - Math.max(start, session.startsAt.getTime());
      const shorter = Math.min(end - start, session.endsAt.getTime() - session.startsAt.getTime());
      return shorter > 0 && overlap >= shorter / 2;
    });
    if (same) {
      same.energyKcal = same.energyKcal ?? workout.energyKcal ?? null;
      same.distanceMeters = same.distanceMeters ?? workout.distanceMeters ?? null;
      same.logged = same.logged || workout.logged;
      if (same.group === "other" && sessionGroup(workout.label) !== "other") {
        same.label = workout.label;
        same.group = sessionGroup(workout.label);
      }
      continue;
    }
    sessions.push({
      id: workout.id,
      label: workout.label,
      group: sessionGroup(workout.label),
      startsAt: workout.startsAt,
      endsAt: workout.endsAt,
      minutes: workout.minutes,
      energyKcal: workout.energyKcal ?? null,
      distanceMeters: workout.distanceMeters ?? null,
      source: "apple_health",
      logged: workout.logged,
    });
  }
  sessions.push(...timed);
  return sessions.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
}

/** Monday of the week a date falls in, as a local date key. */
export function weekStartKey(date: Date): string {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const offset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - offset);
  return localDayKey(day);
}

export type SessionWeek = {
  weekStart: string;
  total: number;
  minutes: number;
  groups: Record<SessionGroup, number>;
};

/** Sessions per Monday-to-Sunday week, oldest first, covering every week in the window. */
export function sessionsByWeek(sessions: HealthSession[], windowKeys: string[]): SessionWeek[] {
  const weeks = new Map<string, SessionWeek>();
  const empty = (weekStart: string): SessionWeek => ({
    weekStart,
    total: 0,
    minutes: 0,
    groups: { walk: 0, strength: 0, mobility: 0, cardio: 0, other: 0 },
  });
  for (const key of windowKeys) {
    const start = weekStartKey(dayKeyDate(key));
    if (!weeks.has(start)) weeks.set(start, empty(start));
  }
  const inWindow = new Set(windowKeys);
  for (const session of sessions) {
    if (!inWindow.has(localDayKey(session.startsAt))) continue;
    const start = weekStartKey(session.startsAt);
    const week = weeks.get(start) ?? empty(start);
    week.total += 1;
    week.minutes += session.minutes;
    week.groups[session.group] += 1;
    weeks.set(start, week);
  }
  return [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

// ── What's coming in ────────────────────────────────────────────────────────

export type DataSourceKey = "sleep" | "steps" | "activeCalories" | "workouts" | "weight" | "restingHeartRate";

export type DataSource = {
  key: DataSourceKey;
  label: string;
  /** Newest date it arrived in the days read, or null. */
  lastDate: string | null;
  /** Arrived today or in the two days before. Workouts and weight get a week. */
  fresh: boolean;
};

/** Each measure and when it last arrived, so a gap says which app to look at. */
export function dataSources(input: {
  days: Map<string, HealthTotalsDay>;
  nights: HealthNight[];
  workoutDates: string[];
  weights: WeightPoint[];
  todayKey: string;
}): DataSource[] {
  const newest = (dates: string[]) => dates.reduce<string | null>((max, date) => (!max || date > max ? date : max), null);
  const measured = (measure: DayMeasure) =>
    newest([...input.days.values()].filter((day) => typeof day[measure] === "number").map((day) => day.date));
  const row = (key: DataSourceKey, label: string, lastDate: string | null, days: number): DataSource => ({
    key,
    label,
    lastDate,
    fresh: lastDate !== null && lastDate >= localDayKey(dayKeyDate(input.todayKey, -days)),
  });
  return [
    row("steps", "Steps", measured("steps"), 2),
    row("activeCalories", "Active calories", measured("activeCalories"), 2),
    row("sleep", "Sleep", newest(input.nights.filter((n) => n.source === "apple_health").map((n) => n.date)), 2),
    row("workouts", "Workouts", newest(input.workoutDates), 7),
    row("weight", "Weight", newest(input.weights.map((point) => point.date)), 7),
    row("restingHeartRate", "Resting heart rate", measured("restingHeartRate"), 2),
  ];
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** Meters → "3.2 mi". */
export function formatMiles(meters: number): string {
  const miles = meters / 1609.344;
  return `${miles >= 10 ? Math.round(miles) : miles.toFixed(1)} mi`;
}

/** kg → "209.4 lb". */
export function formatPounds(kg: number): string {
  return `${kgToLb(kg).toFixed(1)} lb`;
}

/** "2026-12-14" → "Dec 14". */
export function shortDate(key: string): string {
  return dayKeyDate(key).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "2026-12-14" → "M" (weekday initial), for narrow chart labels. */
export function weekdayInitial(key: string): string {
  return dayKeyDate(key).toLocaleDateString("en-US", { weekday: "narrow" });
}
