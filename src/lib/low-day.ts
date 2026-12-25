// Low-day mode: a deliberately tiny version of the day.
//
// Why it exists: the owner's pattern is "big plan on good days, nothing at
// all on bad ones". A short night or a heavy week turns the full plan into a
// wall, so the app goes quiet for days. A low day swaps the plan for four
// small steps and one must-do, and finishing that list counts as a full day.
// Research behind it: if-then plans made in advance (Gollwitzer & Sheeran,
// 2006) and a kind restart after a miss beat guilt (Breines & Chen, 2012).
//
// Storage is the event log only (no table):
//   "streak.low_day_set"   meta { day: "YYYY-MM-DD", on: boolean }
//   "streak.low_day_step"  meta { day, step: string, done: boolean }
//   "streak.rest_menu_set" meta { items: string[] }
// The newest event wins for each day / step / the menu.
//
// Pure and tested in tests/low-day.test.ts. No DB access here.

export const LOW_DAY_SET_EVENT = "streak.low_day_set";
export const LOW_DAY_STEP_EVENT = "streak.low_day_step";
export const REST_MENU_SET_EVENT = "streak.rest_menu_set";

/** Under this much sleep, Today offers a low day. */
export const LOW_DAY_SHORT_SLEEP_MINUTES = 6 * 60;

/** Under this much, the offer also says a word about driving (Tefft, 2018). */
export const DRIVE_CARE_SLEEP_MINUTES = 5 * 60;

export type LowDayStep = { key: string; label: string; hint?: string };

/** The low-day list. Small on purpose: doing it is the whole job. */
export const LOW_DAY_STEPS: readonly LowDayStep[] = [
  { key: "shower", label: "Shower", hint: "Shave too if you like" },
  { key: "coffee", label: "Coffee" },
  { key: "block", label: "One 25-minute block", hint: "On anything at all" },
  { key: "walk", label: "A walk outside", hint: "Arlo counts" },
];

const STEP_KEYS = new Set(LOW_DAY_STEPS.map((step) => step.key));

/** Rest that recharges, offered instead of the feed. Editable. */
export const DEFAULT_REST_MENU: readonly string[] = [
  "Walk with Arlo",
  "A hike with Ana",
  "Play soccer",
  "Long shower or sauna",
  "A fun build with no goal",
  "One YouTube video you pick, then stop",
];

export const REST_MENU_MAX_ITEMS = 8;
export const REST_MENU_ITEM_MAX = 60;

type EventLike = { at: Date; meta: unknown };

function record(meta: unknown): Record<string, unknown> | null {
  return meta && typeof meta === "object" && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : null;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export type LowDayState = {
  on: boolean;
  /** Step keys ticked today. */
  done: Set<string>;
  /** Every step ticked: the day counts as done. */
  complete: boolean;
};

/**
 * The low-day state for one day from both event types (any order). Steps
 * ticked on a day that was later switched back to a full day are kept, so
 * switching back and forth loses nothing.
 */
export function lowDayStateFor(
  day: string,
  setEvents: EventLike[],
  stepEvents: EventLike[],
): LowDayState {
  let on = false;
  let onAt = -Infinity;
  for (const event of setEvents) {
    const meta = record(event.meta);
    if (!meta || meta.day !== day || typeof meta.on !== "boolean") continue;
    const at = event.at.getTime();
    if (at >= onAt) {
      onAt = at;
      on = meta.on;
    }
  }
  const latest = new Map<string, { at: number; done: boolean }>();
  for (const event of stepEvents) {
    const meta = record(event.meta);
    if (!meta || meta.day !== day || typeof meta.step !== "string" || typeof meta.done !== "boolean") continue;
    if (!STEP_KEYS.has(meta.step)) continue;
    const at = event.at.getTime();
    const prev = latest.get(meta.step);
    if (!prev || at >= prev.at) latest.set(meta.step, { at, done: meta.done });
  }
  const done = new Set([...latest].filter(([, value]) => value.done).map(([key]) => key));
  return { on, done, complete: done.size === LOW_DAY_STEPS.length };
}

export function isLowDayStep(step: string): boolean {
  return STEP_KEYS.has(step);
}

export function isDayKey(value: string): boolean {
  return DAY_KEY.test(value);
}

export type LowDayOffer = { reason: "short_sleep"; sleepMinutes: number; line: string } | null;

/**
 * Offer a low day after a short night. Never when the day is already a low
 * day, a rest day, or the person said "full day" today.
 */
export function lowDayOffer(input: {
  sleepMinutes: number | null;
  state: LowDayState;
  /** A "streak.low_day_set" with on=false exists for today (they said no). */
  declinedToday: boolean;
  resting: boolean;
}): LowDayOffer {
  const { sleepMinutes, state, declinedToday, resting } = input;
  if (state.on || declinedToday || resting) return null;
  if (sleepMinutes === null || sleepMinutes <= 0) return null;
  if (sleepMinutes >= LOW_DAY_SHORT_SLEEP_MINUTES) return null;
  const drive = sleepMinutes < DRIVE_CARE_SLEEP_MINUTES ? " Let someone else drive if you can." : "";
  return {
    reason: "short_sleep",
    sleepMinutes,
    line: `${formatSleep(sleepMinutes)} of sleep. A low day is the plan, not a failure.${drive}`,
  };
}

/** True when today has an explicit "full day" choice (low day switched off). */
export function declinedLowDay(day: string, setEvents: EventLike[]): boolean {
  let latest: { at: number; on: boolean } | null = null;
  for (const event of setEvents) {
    const meta = record(event.meta);
    if (!meta || meta.day !== day || typeof meta.on !== "boolean") continue;
    const at = event.at.getTime();
    if (!latest || at >= latest.at) latest = { at, on: meta.on };
  }
  return latest !== null && !latest.on;
}

export function formatSleep(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours === 0) return `${mins}m`;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

/** The newest saved rest menu, or the defaults. */
export function restMenuFrom(events: EventLike[]): string[] {
  let latest: { at: number; items: string[] } | null = null;
  for (const event of events) {
    const meta = record(event.meta);
    if (!meta || !Array.isArray(meta.items)) continue;
    const items = cleanRestMenu(meta.items.filter((item): item is string => typeof item === "string"));
    const at = event.at.getTime();
    if (!latest || at >= latest.at) latest = { at, items };
  }
  return latest && latest.items.length > 0 ? latest.items : [...DEFAULT_REST_MENU];
}

/** Trimmed, unique (case-insensitive), at most REST_MENU_MAX_ITEMS, each capped. */
export function cleanRestMenu(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw.trim().replace(/\s+/g, " ").slice(0, REST_MENU_ITEM_MAX);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === REST_MENU_MAX_ITEMS) break;
  }
  return out;
}

/** One rest idea for today, rotating by day so it isn't always the first. */
export function restPickForDay(menu: string[], day: string): string | null {
  if (menu.length === 0) return null;
  const n = day.split("-").reduce((sum, part) => sum + Number(part), 0);
  return menu[n % menu.length] ?? null;
}
