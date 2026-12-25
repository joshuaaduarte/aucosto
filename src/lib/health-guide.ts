// "Your numbers next to the research" on Health: what guidelines and good
// studies suggest, beside what the last days looked like. Facts and one
// next step, no scores. The evidence behind each target is the entry with the
// same id in src/lib/research.ts. Pure; tested in tests/health-guide.test.ts.

import {
  average,
  clockGap,
  formatClock,
  formatDuration,
  formatNumber,
  minutesAfterNoon,
  nightMinutes,
  type HealthNight,
  type HealthSession,
} from "@/lib/health-trends";

export const SLEEP_MIN_MINUTES = 7 * 60;
/** Share of time in bed that good sleepers are asleep. */
export const EFFICIENCY_LOW = 0.85;
export const EFFICIENCY_HIGH = 0.95;
export const STEPS_TARGET = 7000;
export const MOVE_MINUTES_WEEK = 150;
export const STRENGTH_DAYS_WEEK = 2;
export const CAFFEINE_HOURS_BEFORE_BED = 8.8;

/** Nights or days needed before a row says anything about them. */
const MIN_POINTS = 3;
/** Wake times need a few more before their spread means anything. */
const MIN_WAKES = 5;

export type GuideStatus = "there" | "short" | "unknown";

export type GuideRow = {
  id: "sleep-length" | "bedtime" | "steady-sleep" | "steps" | "movement" | "coffee";
  label: string;
  status: GuideStatus;
  /** What your days say. */
  yours: string;
  /** The one thing worth changing, or null. */
  next: string | null;
};

const DAY = 24 * 60;

/** Sleep a time in bed gives at the low and high share, rounded to 5 minutes. */
export function sleepFromWindow(bedtime: number, wake: number): { inBed: number; low: number; high: number } {
  const inBed = (wake - bedtime + DAY) % DAY;
  const five = (n: number) => Math.round(n / 5) * 5;
  return { inBed, low: five(inBed * EFFICIENCY_LOW), high: five(inBed * EFFICIENCY_HIGH) };
}

/** Bedtime that gives 7 hours at the midpoint share, on the quarter hour. */
export function bedtimeForSleep(wake: number, minutes = SLEEP_MIN_MINUTES): number {
  const inBed = minutes / ((EFFICIENCY_LOW + EFFICIENCY_HIGH) / 2);
  return (Math.round((wake - inBed + DAY) / 15) * 15) % DAY;
}

/** Last coffee for a bedtime, rounded down to the half hour. */
export function lastCoffeeBy(bedtime: number): number {
  return Math.floor((bedtime - CAFFEINE_HOURS_BEFORE_BED * 60 + DAY) / 30) * 30 % DAY;
}

/** Average distance of wake times from their own average, in minutes. */
export function wakeSpread(wakes: Date[]): number | null {
  if (wakes.length < MIN_WAKES) return null;
  const clocks = wakes.map(minutesAfterNoon);
  const mean = average(clocks)!;
  return Math.round(average(clocks.map((clock) => Math.abs(clock - mean)))!);
}

export type GuideInput = {
  nights: HealthNight[];
  /** Whole past days only; today is still filling up. */
  steps: Array<number | null>;
  /** Sessions from the last 7 days. */
  sessionsLast7: Array<Pick<HealthSession, "group" | "minutes" | "startsAt">>;
  coffees: Date[];
  targets: { bedtime: number; wake: number };
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function buildHealthGuide(input: GuideInput): GuideRow[] {
  const { nights, targets } = input;
  const rows: GuideRow[] = [];

  const enough = nights.length >= MIN_POINTS;
  const full = nights.filter((night) => nightMinutes(night) >= SLEEP_MIN_MINUTES).length;
  const mean = average(nights.map(nightMinutes));
  // A hand log is time in bed and an estimate is a quiet phone: both read long.
  const loose = nights.filter((night) => night.asleepMinutes === null || night.source === "estimate").length;
  const sleepThere = enough && mean !== null && mean >= SLEEP_MIN_MINUTES;
  rows.push({
    id: "sleep-length",
    label: "7 hours asleep",
    status: !enough ? "unknown" : sleepThere ? "there" : "short",
    yours: enough
      ? `${formatDuration(mean!)} on average, 7 hours or more on ${full} of ${nights.length} nights.${
          loose > 0 ? " Some nights are time in bed or a guess from your phone, so the real number is probably lower." : ""
        }`
      : "Not enough nights yet.",
    next: null,
  });

  const window = sleepFromWindow(targets.bedtime, targets.wake);
  const needed = bedtimeForSleep(targets.wake);
  const early = clockGap(targets.bedtime, needed) > 0;
  rows.push({
    id: "bedtime",
    label: "A bedtime that fits 7 hours",
    status: early ? "short" : "there",
    yours: `In bed ${formatClock(targets.bedtime)}, up ${formatClock(targets.wake)} is ${formatDuration(window.inBed)} in bed, so about ${formatDuration(window.low)} to ${formatDuration(window.high)} asleep.`,
    next: early
      ? `For 7 hours most nights, be in bed by about ${formatClock(needed)}, or get up ${formatDuration(clockGap(targets.bedtime, needed))} later.`
      : null,
  });

  const spread = wakeSpread(nights.map((night) => night.wakeAt));
  rows.push({
    id: "steady-sleep",
    label: "A steady wake time",
    // No study gives a cut-off, so half an hour is a plain reading of "steady".
    status: spread === null ? "unknown" : spread <= 30 ? "there" : "short",
    yours: spread === null ? "Needs five nights." : `Usually within ${formatDuration(spread)} of your average.`,
    next: spread !== null && spread > 30 ? "Keep the wake time and move bedtime, not the other way round." : null,
  });

  const days = input.steps.filter((value): value is number => value !== null);
  const steps = average(days);
  const stepsKnown = days.length >= MIN_POINTS && steps !== null;
  rows.push({
    id: "steps",
    label: `${formatNumber(STEPS_TARGET)} steps`,
    status: !stepsKnown ? "unknown" : steps >= STEPS_TARGET ? "there" : "short",
    yours: stepsKnown ? `${formatNumber(steps)} a day on average.` : "Not enough days yet.",
    next:
      stepsKnown && steps < STEPS_TARGET
        ? `About ${Math.max(5, Math.round((STEPS_TARGET - steps) / 100 / 5) * 5)} more minutes of walking a day gets there.`
        : null,
  });

  const moved = input.sessionsLast7
    .filter((session) => session.group !== "mobility" && session.group !== "strength")
    .reduce((sum, session) => sum + session.minutes, 0);
  const strengthDays = new Set(
    input.sessionsLast7.filter((session) => session.group === "strength").map((session) => session.startsAt.toDateString()),
  ).size;
  const strengthLeft = Math.max(0, STRENGTH_DAYS_WEEK - strengthDays);
  const minutesLeft = Math.max(0, MOVE_MINUTES_WEEK - moved);
  rows.push({
    id: "movement",
    label: `${MOVE_MINUTES_WEEK} minutes and ${STRENGTH_DAYS_WEEK} strength days a week`,
    status: input.sessionsLast7.length === 0 ? "unknown" : minutesLeft + strengthLeft === 0 ? "there" : "short",
    yours:
      input.sessionsLast7.length === 0
        ? "No sessions seen in the last 7 days."
        : `${formatDuration(moved)} of walks and cardio, ${plural(strengthDays, "strength day")} in the last 7 days.`,
    next:
      input.sessionsLast7.length === 0
        ? null
        : strengthLeft > 0
          ? `${plural(strengthLeft, "more strength day")} is the gap to close first.`
          : minutesLeft > 0
            ? `${formatDuration(minutesLeft)} more this week.`
            : null,
  });

  const cutoff = lastCoffeeBy(targets.bedtime);
  const late = input.coffees.filter((at) => at.getHours() * 60 + at.getMinutes() > cutoff).length;
  rows.push({
    id: "coffee",
    label: `Last coffee by ${formatClock(cutoff)}`,
    status: input.coffees.length === 0 ? "unknown" : late === 0 ? "there" : "short",
    yours:
      input.coffees.length === 0
        ? "No coffees logged."
        : late === 0
          ? `All ${input.coffees.length} logged were before then.`
          : `${late} of ${input.coffees.length} logged ${late === 1 ? "was" : "were"} later than that.`,
    next: null,
  });
  return rows;
}
