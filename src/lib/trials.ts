// Try one idea for two weeks: pick an idea, pick the one number it should
// move, and Aucosto puts the fortnight before next to the fortnight of trying.
// Then you keep it, change it or drop it. One trial at a time.
//
// - Days off and trips are left out on both sides, so a holiday can't make an
//   idea look good or bad. "Before" is the last 14 ordinary days, looking back
//   at most 28.
// - Today never counts (it isn't over). A day with nothing recorded is
//   missing, not zero.
// - A gap is only called real when clearGap says so; otherwise it may be luck.
//
// Event log only: "trial.started" (refId = trial id), "trial.closed" with the
// decision, "trial.reopened" for Undo. Pure; tested in tests/trials.test.ts.
// Data: trials-data.ts.

import { daysBetween, isDateKey } from "@/lib/trips";
import { SURE_GROUP_DAYS, clearGap } from "@/lib/insights/patterns";
import { dayKeysEnding, formatDuration, formatNumber, localDayKey } from "@/lib/health-trends";

export const TRIAL_STARTED_EVENT = "trial.started";
export const TRIAL_CLOSED_EVENT = "trial.closed";
export const TRIAL_REOPENED_EVENT = "trial.reopened";
export const TRIAL_EVENTS = [TRIAL_STARTED_EVENT, TRIAL_CLOSED_EVENT, TRIAL_REOPENED_EVENT];

export const TRIAL_DAYS = 14;
export const TRIAL_LOOKBACK_DAYS = 28;
export const TRIAL_IDEA_MAX = 120;

export const TRIAL_MEASURES = [
  { key: "sleep", label: "Sleep a night", short: "Sleep", better: "more" },
  { key: "steps", label: "Steps a day", short: "Steps", better: "more" },
  { key: "phone", label: "Phone time a day", short: "Phone time", better: "less" },
  { key: "project", label: "Project time a day", short: "Project time", better: "more" },
] as const;
export type TrialMeasure = (typeof TRIAL_MEASURES)[number]["key"];

/** Starting points from the books. Any idea of your own works the same way. */
export const TRIAL_IDEAS: ReadonlyArray<{ idea: string; measure: TrialMeasure }> = [
  { idea: "Charge the phone outside the bedroom", measure: "sleep" },
  { idea: "Same bedtime every night", measure: "sleep" },
  { idea: "No phone until the first block is done", measure: "phone" },
  { idea: "A 10-minute walk after lunch", measure: "steps" },
  { idea: "Write tomorrow's first step before stopping work", measure: "project" },
];

export const TRIAL_DECISIONS = ["keep", "change", "drop", "stopped"] as const;
export type TrialDecision = (typeof TRIAL_DECISIONS)[number];
export const DECISION_LABEL: Record<TrialDecision, string> = {
  keep: "Kept",
  change: "Changed",
  drop: "Dropped",
  stopped: "Stopped early",
};

export type Trial = {
  id: string;
  idea: string;
  measure: TrialMeasure;
  /** For "project": the one it's about, or null for all of them. */
  projectId: string | null;
  projectName: string | null;
  startOn: string;
  decision: TrialDecision | null;
  /** What the numbers said when it was closed. */
  line: string | null;
};

/**
 * The first day that counts. A night belongs to the day you wake up, so a
 * sleep idea starts with tomorrow's; other ideas start today before noon.
 */
export function trialStartDay(measure: TrialMeasure, now: Date): string {
  const later = measure === "sleep" || now.getHours() >= 12;
  return localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + (later ? 1 : 0)));
}

export function isTrialMeasure(value: unknown): value is TrialMeasure {
  return TRIAL_MEASURES.some((measure) => measure.key === value);
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Every trial, newest first. */
export function trialsFromEvents(
  events: ReadonlyArray<{ type: string; refId: string | null; meta: unknown; at: Date }>,
): Trial[] {
  const trials = new Map<string, Trial>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = (event.meta && typeof event.meta === "object" ? event.meta : {}) as Record<string, unknown>;
    if (event.type === TRIAL_STARTED_EVENT) {
      const idea = text(meta.idea)?.slice(0, TRIAL_IDEA_MAX);
      if (!idea || !isTrialMeasure(meta.measure) || !isDateKey(meta.startOn)) continue;
      trials.set(event.refId, {
        id: event.refId,
        idea,
        measure: meta.measure,
        projectId: text(meta.projectId),
        projectName: text(meta.projectName),
        startOn: meta.startOn,
        decision: null,
        line: null,
      });
      continue;
    }
    const trial = trials.get(event.refId);
    if (!trial) continue;
    if (event.type === TRIAL_REOPENED_EVENT) {
      trial.decision = null;
      trial.line = null;
    } else if (TRIAL_DECISIONS.includes(meta.decision as TrialDecision)) {
      trial.decision = meta.decision as TrialDecision;
      trial.line = text(meta.line);
    }
  }
  return [...trials.values()].reverse();
}

export const openTrial = (trials: readonly Trial[]): Trial | null => trials.find((trial) => trial.decision === null) ?? null;

/** Day 1 is the start day (0 = starts tomorrow); `over` once the two weeks have passed. */
export function trialProgress(trial: Pick<Trial, "startOn">, today: string): { day: number; over: boolean } {
  const since = daysBetween(trial.startOn, today);
  return { day: Math.min(TRIAL_DAYS, since + 1), over: since >= TRIAL_DAYS };
}

export type TrialSide = { average: number | null; days: number };
export type TrialResult = {
  before: TrialSide;
  during: TrialSide;
  /** "short": too few days to say. "luck": a gap this size happens by itself. */
  verdict: "short" | "same" | "luck" | "better" | "worse";
  line: string;
};

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

export function formatMeasure(measure: TrialMeasure, value: number): string {
  return measure === "steps" ? formatNumber(Math.round(value)) : formatDuration(Math.round(value));
}

export function compareTrial(input: {
  trial: Pick<Trial, "measure" | "startOn">;
  /** Finished days with a reading, by day key. */
  values: ReadonlyMap<string, number>;
  daysOff: ReadonlySet<string>;
  today: string;
}): TrialResult {
  const { trial, values, daysOff, today } = input;
  const reading = (keys: string[]) =>
    keys.flatMap((key) => (key < today && !daysOff.has(key) && values.has(key) ? [values.get(key)!] : []));
  // dayKeysEnding counts the end day, and the start day belongs to the trial.
  const before = reading(dayKeysEnding(trial.startOn, TRIAL_LOOKBACK_DAYS + 1).slice(0, -1)).slice(-TRIAL_DAYS);
  const during = reading(
    [...values.keys()].filter((key) => key >= trial.startOn && daysBetween(trial.startOn, key) < TRIAL_DAYS).sort(),
  );
  const a = mean(before);
  const b = mean(during);
  const sides = { before: { average: a, days: before.length }, during: { average: b, days: during.length } };
  if (a === null || b === null || before.length < SURE_GROUP_DAYS || during.length < SURE_GROUP_DAYS) {
    return { ...sides, verdict: "short", line: `Too few ordinary days to say. It takes ${SURE_GROUP_DAYS} on each side.` };
  }
  const gap = b - a;
  const size = formatMeasure(trial.measure, Math.abs(gap));
  if (formatMeasure(trial.measure, a) === formatMeasure(trial.measure, b)) {
    return { ...sides, verdict: "same", line: "No change." };
  }
  const moved = `${size} ${gap > 0 ? "more" : "less"}`;
  if (!clearGap(before, during)) return { ...sides, verdict: "luck", line: `${moved}, but your days vary that much anyway.` };
  const wantsMore = TRIAL_MEASURES.find((measure) => measure.key === trial.measure)!.better === "more";
  const better = gap > 0 === wantsMore;
  return {
    ...sides,
    verdict: better ? "better" : "worse",
    line: `${moved}, and more than your days usually vary. ${better ? "It looks like it helps." : "That's the wrong way."}`,
  };
}
