// Which part of the day Today is showing, and what that changes: what leads,
// which three numbers a phone shows, and which asks are worth a row right now.
// Everything else stays one tap away. Pure and server-side; the clock is the
// owner's (the server runs in their timezone). Tested in tests/today-moment.test.ts.

export type DayMoment = "morning" | "day" | "evening";

/** The morning check-in can lead from this hour. */
export const MORNING_FROM_HOUR = 4;
/** …until it's done, or this hour. */
export const MORNING_UNTIL_HOUR = 11;
/** The evening look-back can lead from here, once nothing planned is left. */
export const EVENING_FROM_HOUR = 18;
/** From here it leads even with blocks left. */
export const EVENING_ANYWAY_HOUR = 20;

export function dayMoment(input: {
  hour: number;
  morningCompleted: boolean;
  /** A planned block is running or still to come today. */
  blocksLeft: boolean;
}): DayMoment {
  const { hour, morningCompleted, blocksLeft } = input;
  if (hour >= MORNING_FROM_HOUR && hour < MORNING_UNTIL_HOUR && !morningCompleted) return "morning";
  if (hour >= EVENING_ANYWAY_HOUR || (hour >= EVENING_FROM_HOUR && !blocksLeft)) return "evening";
  return "day";
}

/** Glance tiles in the order they matter; a phone shows the first three. */
export const GLANCE_ORDER: Record<DayMoment, readonly string[]> = {
  morning: ["health", "habits", "streak", "time", "phone", "finance"],
  day: ["time", "habits", "phone", "streak", "health", "finance"],
  evening: ["time", "habits", "phone", "health", "streak", "finance"],
};

export function orderGlance<T extends { key: string }>(tiles: T[], moment: DayMoment): T[] {
  const order = GLANCE_ORDER[moment];
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...tiles].sort((a, b) => rank(a.key) - rank(b.key));
}

/** Rows "For you" shows before the rest fold away. */
export const FOR_YOU_SHOWN = 4;

// When each ask fits. A key that ends in "-" matches every key starting with
// it (one row per day, goal or project). An ask not listed here never counts
// as timely, so it waits in the fold unless there's room.
const FITS: Record<string, readonly DayMoment[]> = {
  stale: ["morning", "day", "evening"],
  "right-now": ["morning", "day", "evening"],
  trip: ["morning", "day", "evening"],
  move: ["morning", "day"],
  "new-job": ["morning", "day"],
  "if-then-": ["morning", "day", "evening"],
  "low-day": ["morning", "day"],
  sleep: ["morning", "day"],
  "plan-": ["morning", "day", "evening"],
  "auto-plan-": ["morning", "evening"],
  "lock-pick": ["morning", "evening"],
  "lock-today": ["day"],
  "reflect-yesterday": ["morning"],
  people: ["morning", "day"],
  "project-steps": ["morning", "day"],
  "project-tools": ["day"],
  "project-talks": ["day"],
  confirm: ["day", "evening"],
  "day-": ["day", "evening"],
  goals: ["day"],
  review: ["evening"],
  trial: ["evening"],
  "decide-by-": ["evening"],
  "decision-": ["evening"],
  "job-leftovers": ["evening"],
  season: ["evening"],
  "phone-changes": ["evening"],
  "agent-added": ["evening"],
  tidy: ["evening"],
};

/** Asks about work, which wait on days off. */
const WORK_KEYS = new Set(["project-tools", "project-talks", "project-steps"]);

function fits(key: string, moment: DayMoment, dayOff: boolean): boolean {
  if (dayOff && WORK_KEYS.has(key)) return false;
  // A day off has room for the weekly review in the daytime too.
  if (dayOff && key === "review" && moment === "day") return true;
  const rule = FITS[key] ?? Object.entries(FITS).find(([name]) => name.endsWith("-") && key.startsWith(name))?.[1];
  return rule?.includes(moment) ?? false;
}

/**
 * The asks worth a row now, and the rest. Questions that fit the hour come
 * first, then other rows that fit, then questions that don't, then the rest;
 * within each, the page's own order holds. One leftover isn't worth a fold.
 */
export function arrangeForYou<T extends { key: string; needsAnswer?: boolean }>(
  items: T[],
  { moment, dayOff }: { moment: DayMoment; dayOff: boolean },
): { shown: T[]; rest: T[] } {
  const score = (item: T) => (fits(item.key, moment, dayOff) ? 2 : 0) + (item.needsAnswer ? 1 : 0);
  const sorted = [...items].sort((a, b) => score(b) - score(a));
  if (sorted.length <= FOR_YOU_SHOWN + 1) return { shown: sorted, rest: [] };
  return { shown: sorted.slice(0, FOR_YOU_SHOWN), rest: sorted.slice(FOR_YOU_SHOWN) };
}
