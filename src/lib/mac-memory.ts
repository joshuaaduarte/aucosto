// Remembered answers for Mac time. The Mac says which app was in front, not
// what you were doing: Claude and Chrome are open for everything. So a
// stretch is named by what you called similar ones before: the same apps,
// around the same hour, on the same kind of day (weekday or weekend).
//
// Every tracked entry that sat over Mac use is an answer, so there is nothing
// to set up. "Always" turns one answer into a rule: from then on, matching
// stretches on finished days log themselves as estimates, listed in "Filled
// in for you" with Undo. What a rule logged never teaches anything.
//
// Pure: no DB. Tested in tests/mac-memory.test.ts. Loader:
// src/lib/mac-memory-data.ts.

import { ESTIMATED_MARKER, durationKey } from "@/lib/learned-durations";
import type { StretchEvidence } from "@/lib/project-evidence";

export type MacSession = { app: string; start: number; end: number };
export type DayPart = "morning" | "afternoon" | "evening";

export type MacAnswer = {
  key: string;
  label: string;
  category: string | null;
  /** Share of the stretch per app, adding up to 1. */
  apps: Map<string, number>;
  /** Middle of the stretch. */
  at: Date;
};

export type RememberedAnswer = {
  label: string;
  category: string | null;
  /** Different days you gave this answer for a stretch like this. */
  days: number;
};

export type MacRule = {
  key: string;
  app: string;
  part: DayPart;
  weekend: boolean;
  label: string;
  category: string | null;
  setAt: Date;
};

export const MAC_MEMORY_DAYS = 35;
/** Notes on an entry a rule logged. */
export const MAC_RULE_NOTE = `${ESTIMATED_MARKER} logged by your "always" answer for Mac time`;
/** Fewer days than this is a coincidence, not a habit. */
export const REMEMBER_MIN_DAYS = 2;
/** The answer must hold this much of the weight among similar stretches. */
const REMEMBER_MIN_SHARE = 0.6;
/** How alike a past stretch must be to count at all (0 to 1). */
const SIMILAR_MIN = 0.35;
const MIN_OVERLAP_MS = 15 * 60_000;
/** Mac use must fill this much of an entry for it to be an answer about the Mac. */
const MIN_ENTRY_SHARE = 0.4;
const HALF_LIFE_DAYS = 14;
const DAY_MS = 86_400_000;

const isWeekend = (date: Date) => date.getDay() === 0 || date.getDay() === 6;

export function dayPart(date: Date): DayPart {
  const hour = date.getHours();
  // The small hours belong to the evening before.
  if (hour < 4 || hour >= 17) return "evening";
  return hour < 12 ? "morning" : "afternoon";
}

/** Each app's share of the Mac use inside [start, end); empty when there was none. */
export function appShares(sessions: MacSession[], start: Date, end: Date): { apps: Map<string, number>; ms: number } {
  const lo = start.getTime();
  const hi = end.getTime();
  const byApp = new Map<string, number>();
  let ms = 0;
  for (const session of sessions) {
    const length = Math.min(hi, session.end) - Math.max(lo, session.start);
    if (length <= 0) continue;
    byApp.set(session.app, (byApp.get(session.app) ?? 0) + length);
    ms += length;
  }
  for (const [app, length] of byApp) byApp.set(app, length / ms);
  return { apps: byApp, ms };
}

export function topApp(apps: Map<string, number>): string | null {
  return [...apps.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

const middle = (start: Date, end: Date) => new Date((start.getTime() + end.getTime()) / 2);

/** Tracked entries that sat over Mac use: each one says what that use was. */
export function answersFrom(
  entries: { label: string; category: string | null; notes?: string | null; startedAt: Date; endedAt: Date | null }[],
  sessions: MacSession[],
): MacAnswer[] {
  const out: MacAnswer[] = [];
  for (const entry of entries) {
    if (!entry.endedAt || entry.notes?.includes(MAC_RULE_NOTE)) continue;
    const key = durationKey(entry.label);
    if (!key) continue;
    const { apps, ms } = appShares(sessions, entry.startedAt, entry.endedAt);
    if (ms < MIN_OVERLAP_MS || ms < (entry.endedAt.getTime() - entry.startedAt.getTime()) * MIN_ENTRY_SHARE) continue;
    out.push({ key, label: entry.label.trim(), category: entry.category, apps, at: middle(entry.startedAt, entry.endedAt) });
  }
  return out;
}

function hoursApart(a: Date, b: Date): number {
  const diff = Math.abs(a.getHours() + a.getMinutes() / 60 - (b.getHours() + b.getMinutes() / 60));
  return Math.min(diff, 24 - diff);
}

/** 0 to 1: shared apps, scaled down for a different hour or kind of day. */
function likeness(apps: Map<string, number>, at: Date, answer: MacAnswer): number {
  let shared = 0;
  for (const [app, share] of apps) shared += Math.min(share, answer.apps.get(app) ?? 0);
  const apart = hoursApart(at, answer.at);
  const hour = apart <= 2 ? 1 : apart <= 4 ? 0.6 : 0.2;
  return shared * hour * (isWeekend(at) === isWeekend(answer.at) ? 1 : 0.6);
}

/**
 * What you usually call a stretch like this one, or null when similar
 * stretches are too few or disagree.
 */
export function rememberedAnswer(
  stretch: { start: Date; end: Date },
  sessions: MacSession[],
  answers: MacAnswer[],
): RememberedAnswer | null {
  const { apps } = appShares(sessions, stretch.start, stretch.end);
  if (apps.size === 0) return null;
  const at = middle(stretch.start, stretch.end);
  const groups = new Map<string, { weight: number; days: Set<string>; newest: MacAnswer }>();
  let total = 0;
  for (const answer of answers) {
    const like = likeness(apps, at, answer);
    if (like < SIMILAR_MIN) continue;
    const age = Math.max(0, at.getTime() - answer.at.getTime()) / DAY_MS;
    const weight = like * 0.5 ** (age / HALF_LIFE_DAYS);
    total += weight;
    const group = groups.get(answer.key) ?? { weight: 0, days: new Set<string>(), newest: answer };
    group.weight += weight;
    group.days.add(answer.at.toDateString());
    if (answer.at >= group.newest.at) group.newest = answer;
    groups.set(answer.key, group);
  }
  const best = [...groups.values()].sort((a, b) => b.weight - a.weight)[0];
  if (!best || best.days.size < REMEMBER_MIN_DAYS || best.weight < total * REMEMBER_MIN_SHARE) return null;
  return { label: best.newest.label, category: best.newest.category, days: best.days.size };
}

/**
 * Your past answer among the other reasons: after the plan (it names this very
 * day), before commits and issues (which may be an agent's work).
 */
export function withRemembered(
  evidence: StretchEvidence[],
  remembered: RememberedAnswer | null,
  input: { planned: boolean; projectId: string | null },
): StretchEvidence[] {
  if (!remembered) return evidence;
  const why = `your answer on ${remembered.days} days like this`;
  const same = evidence.findIndex((row) => durationKey(row.label) === durationKey(remembered.label));
  if (same >= 0) return evidence.map((row, index) => (index === same ? { ...row, why: `${row.why}, ${why}` } : row));
  const mine: StretchEvidence = { label: remembered.label, category: remembered.category, projectId: input.projectId, why };
  const at = input.planned ? 1 : 0;
  return [...evidence.slice(0, at), mine, ...evidence.slice(at)].slice(0, 2);
}

// ── "Always" ────────────────────────────────────────────────────────────────

/** What a rule for this stretch would cover: its main app, part of day and kind of day. */
export function ruleScope(
  stretch: { start: Date; end: Date },
  sessions: MacSession[],
): Pick<MacRule, "key" | "app" | "part" | "weekend"> | null {
  const app = topApp(appShares(sessions, stretch.start, stretch.end).apps);
  if (!app) return null;
  const at = middle(stretch.start, stretch.end);
  const part = dayPart(at);
  const weekend = isWeekend(at);
  return { app, part, weekend, key: ruleKey({ app, part, weekend }) };
}

export function ruleKey(scope: Pick<MacRule, "app" | "part" | "weekend">): string {
  return `${scope.app}|${scope.part}|${scope.weekend ? "weekend" : "weekday"}`;
}

/** "Claude on weekday mornings" */
export function ruleScopeLabel(scope: Pick<MacRule, "app" | "part" | "weekend">): string {
  return `${scope.app} on ${scope.weekend ? "weekend" : "weekday"} ${scope.part}s`;
}

/** Newest event per rule wins; a stopped rule is gone. Events oldest first. */
export function foldMacRules(
  events: { refId: string | null; meta: unknown; at: Date; stopped: boolean }[],
): MacRule[] {
  const rules = new Map<string, MacRule>();
  for (const event of events) {
    if (!event.refId) continue;
    rules.delete(event.refId);
    if (event.stopped) continue;
    const m = (event.meta ?? {}) as Record<string, unknown>;
    const part = m.part === "morning" || m.part === "afternoon" || m.part === "evening" ? m.part : null;
    if (typeof m.app !== "string" || typeof m.label !== "string" || !m.label || !part) continue;
    rules.set(event.refId, {
      key: event.refId,
      app: m.app,
      part,
      weekend: m.weekend === true,
      label: m.label,
      category: typeof m.category === "string" && m.category ? m.category : null,
      setAt: event.at,
    });
  }
  return [...rules.values()];
}

/** The rule that logs this stretch, unless the plan says it was something else. */
export function ruleFor(
  stretch: { start: Date; end: Date },
  sessions: MacSession[],
  rules: MacRule[],
  plannedLabel: string | null,
): MacRule | null {
  const scope = ruleScope(stretch, sessions);
  const rule = scope ? rules.find((item) => item.key === scope.key) : undefined;
  if (!rule) return null;
  return plannedLabel && durationKey(plannedLabel) !== durationKey(rule.label) ? null : rule;
}

const midnight = (date: Date, offset = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);

/** How many finished days back the rules look. */
export const RULE_DAYS_BACK = 3;

/**
 * Finished days the rules still have to go through, oldest first: not before
 * the first rule was set, not done already, and fully reported by the Mac
 * (it may sync hours late).
 */
export function ruleDays(input: { rules: MacRule[]; doneDays: Set<string>; macThrough: number | null; now: Date }): Date[] {
  if (input.rules.length === 0 || input.macThrough === null) return [];
  const firstRule = midnight(new Date(Math.min(...input.rules.map((rule) => rule.setAt.getTime()))));
  const out: Date[] = [];
  for (let back = RULE_DAYS_BACK; back >= 1; back--) {
    const day = midnight(input.now, -back);
    if (day < firstRule || input.doneDays.has(macDayKey(day)) || input.macThrough < midnight(day, 1).getTime()) continue;
    out.push(day);
  }
  return out;
}

export const macDayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
