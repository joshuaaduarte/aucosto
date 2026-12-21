// Habit trim: when the list has grown past what anyone keeps up with, offer
// to keep a few (the ones Apple Health can fill in by itself first, then the
// ones still being done) and archive the rest. Nothing is deleted; one event
// holds the batch so a single Undo brings every habit back. Pure: the
// service (services/habits/trim.ts) applies it.

import type { HealthMetric } from "@/lib/health-habits";

export const HABIT_TRIMMED_EVENT = "habit.trimmed";
export const HABIT_TRIM_UNDONE_EVENT = "habit.trim_undone";
export const HABIT_TRIM_SNOOZED_EVENT = "habit.trim_snoozed";

/** Offer the trim from this many active habits. */
export const TRIM_OFFER_FROM = 8;
/** How many the offer keeps by default. */
export const TRIM_KEEP = 4;
/** "Not now" (or a trim) keeps the offer away this long. */
export const TRIM_QUIET_DAYS = 30;
/** How long "N habits archived · Undo" stays on the page. */
export const TRIM_NOTICE_DAYS = 7;

const SOURCES: Array<{ test: RegExp; metric: HealthMetric; words: string }> = [
  { test: /\bsteps?\b/i, metric: "steps", words: "Apple Health counts your steps" },
  { test: /\bweigh|\bweight\b/i, metric: "weighIn", words: "ticks when a weight reaches Apple Health" },
  { test: /\bmeditat|\bmindful/i, metric: "mindfulMinutes", words: "ticks from mindful minutes in Apple Health" },
  { test: /\b(run|workout|exercise|gym|lift)\b/i, metric: "workouts", words: "ticks when a workout reaches Apple Health" },
  { test: /\bsleep\b/i, metric: "sleepHours", words: "ticks from last night's sleep in Apple Health" },
];

/** The Apple Health measure a habit's name points at, if any. */
export function autoSourceFor(title: string): { metric: HealthMetric; words: string } | null {
  const hit = SOURCES.find((source) => source.test.test(title));
  return hit ? { metric: hit.metric, words: hit.words } : null;
}

export type TrimHabit = {
  id: string;
  title: string;
  strength: number;
  /** 0 to 100. */
  completionRate30d: number;
  healthMetric: HealthMetric | null;
  createdAt: Date;
};

export type TrimRow = {
  id: string;
  title: string;
  /** Why it is worth keeping, or how little it has been done. */
  why: string;
  /** The measure to link when kept (null = nothing to link, or linked already). */
  link: HealthMetric | null;
};

export type TrimPlan = { keep: TrimRow[]; archive: TrimRow[] };

function describe(habit: TrimHabit): { why: string; link: HealthMetric | null; auto: boolean } {
  const source = autoSourceFor(habit.title);
  if (habit.healthMetric) return { why: "fills itself from Apple Health", link: null, auto: true };
  if (source) return { why: source.words, link: source.metric, auto: true };
  const pct = Math.round(habit.completionRate30d);
  return { why: pct > 0 ? `done ${pct}% of the last 30 days` : "not done in the last 30 days", link: null, auto: false };
}

/**
 * Which habits to keep: ones a device can fill in first, then by strength.
 * Ties go to the older habit. Null when the list is short enough already.
 */
export function planHabitTrim(habits: TrimHabit[], keep = TRIM_KEEP): TrimPlan | null {
  if (habits.length < TRIM_OFFER_FROM) return null;
  const ranked = habits
    .map((habit) => {
      const info = describe(habit);
      // Steps arrive every day with no effort at all, so they edge out the
      // measures that still need the thing done (a workout, a weigh-in).
      const effortless = (habit.healthMetric ?? info.link) === "steps" ? 15 : 0;
      const score = (info.auto ? 50 : 0) + effortless + habit.strength * 10 + habit.completionRate30d / 5;
      return { habit, info, score };
    })
    .sort((a, b) => b.score - a.score || a.habit.createdAt.getTime() - b.habit.createdAt.getTime());
  const row = ({ habit, info }: (typeof ranked)[number]): TrimRow => ({
    id: habit.id,
    title: habit.title,
    why: info.why,
    link: info.link,
  });
  return { keep: ranked.slice(0, keep).map(row), archive: ranked.slice(keep).map(row) };
}

/** Ids stored on a `habit.trimmed` event (bad values dropped). */
export function trimmedIdsFromMeta(meta: unknown): string[] {
  const raw = meta && typeof meta === "object" ? (meta as Record<string, unknown>).archivedIds : null;
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
}

/** "9 habits archived." */
export function trimHeadline(count: number): string {
  return `${count} habit${count === 1 ? "" : "s"} archived.`;
}
