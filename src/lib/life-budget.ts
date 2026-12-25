// The hours budget: each goal gets a number of hours a week, tracked time
// fills it, and at the end of the week a goal was either funded or not.
//
// - A goal is a name, weekly minutes and the words that count toward it
//   ("dash", "gym"). A tracked entry counts toward the first goal whose words
//   appear in its label, category or project. Saying "count this activity
//   toward X" (or toward nothing) wins over the words, for every entry with
//   that activity name.
// - Only tracked time counts. Time at the Mac nothing tracked, that the plan
//   or a project's own tools say was this goal, is shown as "maybe" and never
//   funds anything until it is logged.
// - Goals are saved as one "goals.set" event with the Monday they start.
//   A week is judged by the newest save that starts on or before it, so
//   changing next week's hours never moves this week's goalposts, and weeks
//   before the first start only show where the hours went.
// - Rest days shrink the week: three days off ask for 4/7 of the hours.
//
// Pure: no DB. Loader: src/lib/life-budget-data.ts. Tested in
// tests/life-budget.test.ts.

import { mergeSpans, type Span } from "@/lib/device-activity";
import { durationKey, formatMinutes } from "@/lib/learned-durations";
import { fitTasksIntoDay, type BusyWindow } from "@/lib/task-fit";
import { normalizeCategory } from "@/lib/time-categories";
import { weekKey } from "@/lib/weekly-review";

export const GOALS_SET_EVENT = "goals.set";
export const GOALS_COUNTED_AS_EVENT = "goals.counted_as";

export const GOAL_LIMIT = 6;
export const GOAL_NAME_MAX = 60;
export const GOAL_WORD_LIMIT = 24;
export const GOAL_WORD_MAX = 40;
export const GOAL_MAX_MINUTES = 80 * 60;
/** Weeks of history shown before the one in view. */
export const HISTORY_WEEKS = 4;

/** What a week holds once these are taken out, for the "does it add up" line. */
export const WEEK_HOURS = 168;
export const SLEEP_HOURS = 56;
export const JOB_HOURS = 50;

const MINUTE = 60_000;

export type LifeGoal = { id: string; name: string; minutes: number; words: string[] };

export type GoalPlan = { goals: LifeGoal[]; /** Monday "YYYY-MM-DD". */ startsWeek: string };

/** Starting point for someone with no goals yet. Hours are only a suggestion. */
export const STARTER_GOALS: LifeGoal[] = [
  { id: "business", name: "Build a business", minutes: 600, words: ["startup", "business", "customers", "investors"] },
  {
    id: "shape",
    name: "Get in great shape",
    minutes: 300,
    words: ["exercise", "workout", "gym", "walk", "run", "running", "hike", "stretch", "mobility", "yoga", "strength"],
  },
  {
    id: "people",
    name: "Family and friends",
    minutes: 600,
    words: ["family", "friend", "parents", "mom", "dad", "date night", "social"],
  },
  { id: "money", name: "Comfortable with money", minutes: 60, words: ["money", "budget", "finance", "taxes"] },
];

/**
 * Everyday words that mean something else at a job ("walk through the spec",
 * "mass budget"). On an entry in the Work category they don't count; names
 * you typed yourself still do.
 */
const EVERYDAY_WORDS = new Set(STARTER_GOALS.flatMap((goal) => goal.words));

// ── Saved events ───────────────────────────────────────────────────────────

const WEEK_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Trimmed, lower-cased, unique words, at most GOAL_WORD_LIMIT. */
export function cleanWords(words: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of words) {
    const word = raw.replace(/\s+/g, " ").trim().toLowerCase().slice(0, GOAL_WORD_MAX);
    if (word.length >= 2) out.add(word);
  }
  return [...out].slice(0, GOAL_WORD_LIMIT);
}

export function parseGoalPlan(meta: unknown): GoalPlan | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const { goals, startsWeek } = meta as Record<string, unknown>;
  if (typeof startsWeek !== "string" || !WEEK_KEY.test(startsWeek) || !Array.isArray(goals)) return null;
  const parsed = goals.flatMap((raw): LifeGoal[] => {
    if (!raw || typeof raw !== "object") return [];
    const { id, name, minutes, words } = raw as Record<string, unknown>;
    if (typeof id !== "string" || !id || typeof name !== "string" || !name.trim()) return [];
    if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) return [];
    return [
      {
        id,
        name: name.trim().slice(0, GOAL_NAME_MAX),
        minutes: Math.min(GOAL_MAX_MINUTES, Math.round(minutes)),
        words: cleanWords(Array.isArray(words) ? words.filter((word): word is string => typeof word === "string") : []),
      },
    ];
  });
  return { goals: parsed.slice(0, GOAL_LIMIT), startsWeek };
}

type StoredEvent = { refId: string | null; meta: unknown; at: Date };

/** Saved plans, newest save first. */
export function goalPlans(events: StoredEvent[]): GoalPlan[] {
  return [...events]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .flatMap((event) => {
      const plan = parseGoalPlan(event.meta);
      return plan ? [plan] : [];
    });
}

/** The plan that judges the week starting on `week`; null before any starts. */
export function planForWeek(plans: GoalPlan[], week: string): GoalPlan | null {
  return plans.find((plan) => plan.startsWeek <= week) ?? null;
}

/** Activity key -> goal id, or null for "counts toward nothing". */
export type CountedAs = Map<string, string | null>;

/** Newest answer per activity wins; "auto" goes back to the words. */
export function countedAsFrom(events: StoredEvent[]): CountedAs {
  const out: CountedAs = new Map();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const goalId = (event.meta as { goalId?: unknown } | null)?.goalId;
    if (goalId === "auto") out.delete(event.refId);
    else if (goalId === null) out.set(event.refId, null);
    else if (typeof goalId === "string") out.set(event.refId, goalId);
  }
  return out;
}

// ── What counts toward what ────────────────────────────────────────────────

export type GoalMatcher = (item: { label: string; category?: string | null; project?: string | null }) => string | null;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function wordsPattern(words: string[]): RegExp | null {
  if (words.length === 0) return null;
  // "walk" also reads "walks" and "walking".
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escapeRegExp).join("|")})(?:s|ing)?(?![\\p{L}\\p{N}])`, "iu");
}

export function makeGoalMatcher(goals: LifeGoal[], countedAs: CountedAs = new Map()): GoalMatcher {
  const ids = new Set(goals.map((goal) => goal.id));
  const rules = goals.map((goal) => {
    const words = cleanWords(goal.words);
    return {
      id: goal.id,
      nameKey: durationKey(goal.name),
      all: wordsPattern(words),
      atWork: wordsPattern(words.filter((word) => !EVERYDAY_WORDS.has(word))),
    };
  });
  return ({ label, category, project }) => {
    const key = durationKey(label);
    const answer = countedAs.get(key);
    if (answer === null) return null;
    if (answer !== undefined && ids.has(answer)) return answer;
    const text = [label, category, project].filter(Boolean).join(" | ");
    const job = normalizeCategory(category) === "work";
    for (const rule of rules) {
      if (rule.nameKey && rule.nameKey === key) return rule.id;
      if ((job ? rule.atWork : rule.all)?.test(text)) return rule.id;
    }
    return null;
  };
}

// ── One week ───────────────────────────────────────────────────────────────

export type BudgetEntry = {
  label: string;
  category: string | null;
  project: string | null;
  startedAt: Date;
  /** Null while a timer runs: counts up to now. */
  endedAt: Date | null;
};

/** An untracked stretch at the Mac and what it probably was. */
export type MaybeStretch = { label: string; category: string | null; why: string; minutes: number };

export type BudgetActivity = { key: string; label: string; minutes: number };

export type GoalStatus = "funded" | "open" | "short" | "watching" | "off";

export type GoalWeek = {
  id: string;
  name: string;
  /** What this week asks: the weekly hours, less for rest days. */
  budgetMinutes: number;
  minutes: number;
  /** 0 to 1. */
  share: number;
  maybeMinutes: number;
  maybeWhy: string | null;
  status: GoalStatus;
  /** "3h to go, about 45m a day" */
  line: string;
  activities: BudgetActivity[];
  /** What you most often do for it, this week or the weeks before; null when nothing counted. */
  usual: string | null;
  /** Minutes in each of the weeks before, oldest first. */
  history: number[];
};

export type BudgetWeek = {
  week: string;
  /** The week is over. */
  finished: boolean;
  /** Days left, today included; 0 once finished. */
  daysLeft: number;
  restDays: number;
  /** False before the goals' first Monday: hours are shown, nothing is judged. */
  judged: boolean;
  startsWeek: string | null;
  goals: GoalWeek[];
  fundedCount: number;
  /** Tracked time that counted toward no goal, longest first. */
  other: BudgetActivity[];
  otherMinutes: number;
  phoneMinutes: number;
};

function addDays(date: Date, days: number): Date {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

/** Monday 00:00 local of `date`'s week. */
export function weekStart(date: Date): Date {
  return new Date(`${weekKey(date)}T00:00:00`);
}

const dayKey = (date: Date) => date.toLocaleDateString("en-CA");
const spanMinutes = (spans: Span[]) =>
  Math.round(mergeSpans(spans).reduce((sum, span) => sum + (span.end - span.start), 0) / MINUTE);

function clip(entry: { startedAt: Date; endedAt: Date | null }, from: number, to: number, now: Date): Span | null {
  const start = Math.max(from, entry.startedAt.getTime());
  const end = Math.min(to, (entry.endedAt ?? now).getTime());
  return end > start ? { start, end } : null;
}

/** One activity, several spellings ("Dash", "Dash: PR reviews"): the plainest names it. */
const shorter = (a: string, b: string) => (b.length < a.length ? b : a);

/** Per goal: its merged spans (a minute logged twice counts once) and activities. */
function countWeek(entries: BudgetEntry[], match: GoalMatcher, from: Date, to: Date, now: Date) {
  const spans = new Map<string | null, Span[]>();
  const activities = new Map<string | null, Map<string, BudgetActivity>>();
  for (const entry of entries) {
    if (normalizeCategory(entry.category) === "sleep") continue;
    const span = clip(entry, from.getTime(), to.getTime(), now);
    if (!span) continue;
    const goal = match(entry);
    spans.set(goal, [...(spans.get(goal) ?? []), span]);
    const key = durationKey(entry.label);
    const rows = activities.get(goal) ?? new Map<string, BudgetActivity>();
    const label = entry.label.replace(/\s*\([^)]*\)/g, "").trim() || entry.label;
    const row = rows.get(key) ?? { key, label, minutes: 0 };
    row.label = shorter(row.label, label);
    row.minutes += (span.end - span.start) / MINUTE;
    rows.set(key, row);
    activities.set(goal, rows);
  }
  return {
    minutes: (goal: string | null) => spanMinutes(spans.get(goal) ?? []),
    activities: (goal: string | null) =>
      [...(activities.get(goal)?.values() ?? [])]
        .map((row) => ({ ...row, minutes: Math.round(row.minutes) }))
        .filter((row) => row.minutes > 0)
        .sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label)),
  };
}

/** The activity with the most minutes across the weeks given. */
function usualActivity(rows: BudgetActivity[]): string | null {
  const totals = new Map<string, BudgetActivity>();
  for (const row of rows) {
    const total = totals.get(row.key);
    if (total) {
      total.minutes += row.minutes;
      total.label = shorter(total.label, row.label);
    }
    else totals.set(row.key, { ...row });
  }
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes)[0]?.label ?? null;
}

const roundUp5 = (minutes: number) => Math.ceil(minutes / 5) * 5;

export function buildBudgetWeek(input: {
  /** Any moment in the week to show. */
  day: Date;
  now: Date;
  plans: GoalPlan[];
  countedAs: CountedAs;
  /** From HISTORY_WEEKS before the week, on. */
  entries: BudgetEntry[];
  maybes?: MaybeStretch[];
  restDays?: ReadonlySet<string>;
  phone?: Array<{ start: Date; end: Date }>;
  historyWeeks?: number;
}): BudgetWeek | null {
  const { now, plans } = input;
  const start = weekStart(input.day);
  const end = addDays(start, 7);
  const key = weekKey(start);
  const active = planForWeek(plans, key);
  // Before the first start, show the hours against the goals to come.
  const plan = active ?? plans[0] ?? null;
  if (!plan || plan.goals.length === 0) return null;

  const finished = now >= end;
  const days = Array.from({ length: 7 }, (_, index) => dayKey(addDays(start, index)));
  const isRest = (day: string) => input.restDays?.has(day) ?? false;
  const restDays = days.filter(isRest).length;
  const daysLeft = finished ? 0 : days.filter((day) => day >= dayKey(now)).length;
  // Days off don't share the load, unless only days off are left.
  const workingDaysLeft = finished ? 0 : days.filter((day) => day >= dayKey(now) && !isRest(day)).length || daysLeft;

  const match = makeGoalMatcher(plan.goals, input.countedAs);
  const counted = countWeek(input.entries, match, start, end, now);
  const past = Array.from({ length: input.historyWeeks ?? HISTORY_WEEKS }, (_, index, all = input.historyWeeks ?? HISTORY_WEEKS) => {
    const from = addDays(start, -7 * (all - index));
    return countWeek(input.entries, match, from, addDays(from, 7), now);
  });

  const goals = plan.goals.map((goal): GoalWeek => {
    const minutes = counted.minutes(goal.id);
    const budget = Math.round((goal.minutes * (7 - restDays)) / 7);
    const maybes = (input.maybes ?? []).filter((maybe) => match(maybe) === goal.id);
    const left = budget - minutes;
    const status: GoalStatus = !active ? "watching" : restDays === 7 ? "off" : left <= 0 ? "funded" : finished ? "short" : "open";
    const line =
      status === "watching"
        ? `${formatMinutes(goal.minutes)} a week from ${mondayLabel(plan.startsWeek)}`
        : status === "off"
          ? "Week off, nothing asked"
          : status === "funded"
          ? "Funded"
          : status === "short"
            ? minutes === 0
              ? "Got no tracked time"
              : `${formatMinutes(left)} short`
            : workingDaysLeft > 1
              ? `${formatMinutes(left)} to go, about ${formatMinutes(roundUp5(left / workingDaysLeft))} a day`
              : `${formatMinutes(left)} to go, today is the last day`;
    return {
      id: goal.id,
      name: goal.name,
      budgetMinutes: budget,
      minutes,
      share: budget > 0 ? Math.min(1, minutes / budget) : 1,
      maybeMinutes: maybes.reduce((sum, maybe) => sum + maybe.minutes, 0),
      maybeWhy: maybes[0]?.why ?? null,
      status,
      line,
      activities: counted.activities(goal.id),
      usual: usualActivity([counted, ...past].flatMap((week) => week.activities(goal.id))),
      history: past.map((week) => week.minutes(goal.id)),
    };
  });

  return {
    week: key,
    finished,
    daysLeft,
    restDays,
    judged: active !== null,
    startsWeek: active ? null : plan.startsWeek,
    goals,
    fundedCount: goals.filter((goal) => goal.status === "funded").length,
    other: counted.activities(null),
    otherMinutes: counted.minutes(null),
    phoneMinutes: spanMinutes(
      (input.phone ?? []).flatMap((session) => {
        const span = clip({ startedAt: session.start, endedAt: session.end }, start.getTime(), end.getTime(), now);
        return span ? [span] : [];
      }),
    ),
  };
}

/** "Monday, Jan 4" */
export function mondayLabel(week: string): string {
  return new Date(`${week}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

export function budgetHeadline(view: BudgetWeek): string {
  const total = view.goals.length;
  if (!view.judged) {
    if (view.finished) return `Where the hours went. Your budget starts ${mondayLabel(view.startsWeek!)}.`;
    return `Your budget starts ${mondayLabel(view.startsWeek!)}. Until then this only shows where the hours went.`;
  }
  if (view.restDays === 7) return "A week off. Whatever you put in is extra.";
  if (view.finished) return `${view.fundedCount} of ${total} goals funded.`;
  const left = view.daysLeft === 1 ? "last day of the week" : `${view.daysLeft} days left`;
  return view.fundedCount === total ? `Every goal is funded, ${left}.` : `${view.fundedCount} of ${total} goals funded, ${left}.`;
}

/** "Watched phone apps got 11h. Dash got 6h." Null when the phone sent nothing. */
export function phoneLine(view: BudgetWeek): string | null {
  if (view.phoneMinutes < 30) return null;
  const top = [...view.goals].sort((a, b) => b.budgetMinutes - a.budgetMinutes)[0]!;
  return `Watched phone apps got ${formatMinutes(view.phoneMinutes)}. ${top.name} got ${formatMinutes(top.minutes)}.`;
}

/** The goal furthest from its hours, or null when none is short. */
export function neediestGoal(view: BudgetWeek): GoalWeek | null {
  if (!view.judged) return null;
  return (
    view.goals
      .filter((goal) => goal.status === "open" || goal.status === "short")
      .sort((a, b) => a.share - b.share || b.budgetMinutes - a.budgetMinutes)[0] ?? null
  );
}

// ── One hour, booked ───────────────────────────────────────────────────────

export const BOOK_MINUTES = 60;
export const BOOK_DAYS_AHEAD = 7;

export type OpenSlot = { startsAt: Date; endsAt: Date };

/**
 * Up to three open hours in the next week, on different days: the first two
 * that fit and the first weekend one. Weekdays 8 to 6:30 are taken by the job
 * and the drive home; rest days and trips are left alone.
 */
export function openSlots(
  busy: BusyWindow[],
  now: Date,
  restDays: ReadonlySet<string> = new Set(),
  minutes = BOOK_MINUTES,
  /** A task for the job goes inside working hours instead of around them. */
  workHoursOnly = false,
): OpenSlot[] {
  const found: OpenSlot[] = [];
  for (let ahead = 0; ahead < BOOK_DAYS_AHEAD; ahead += 1) {
    const day = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), ahead);
    if (restDays.has(dayKey(day))) continue;
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const at = (hour: number, minute: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);
    const job = weekend || workHoursOnly ? [] : [{ startsAt: at(8, 0), endsAt: at(18, 30), bufferAfterMinutes: 0 }];
    const slot = fitTasksIntoDay({
      tasks: [{ id: "goal", title: "goal", estimatedMinutes: minutes, minutes, source: "default", workHoursOnly }],
      busy: [...busy, ...job],
      day,
      now,
    }).placed[0];
    if (slot) found.push({ startsAt: slot.startsAt, endsAt: slot.endsAt });
  }
  const picks = found.slice(0, 2);
  const weekend = found.slice(2).find((slot) => slot.startsAt.getDay() === 0 || slot.startsAt.getDay() === 6);
  const third = weekend ?? found[2];
  return third ? [...picks, third] : picks;
}

/** "28h of about 62h" facts for the editor. */
export function budgetAddsUp(totalMinutes: number): { total: string; free: number; over: boolean } {
  const free = WEEK_HOURS - SLEEP_HOURS - JOB_HOURS;
  return { total: formatMinutes(totalMinutes), free, over: totalMinutes > free * 60 };
}
