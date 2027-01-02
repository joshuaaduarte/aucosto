// How Mini Josh earns his room (Josh, 2026-12-25: "we started with me having
// too much, I want to work for it"). He starts with a folding table, a stool,
// a bed and some moving boxes, and four things build the rest:
//
//  1. Focus hours open his room. A clean 25-minute block (rules in
//     mini-me-focus.ts) adds to a lifetime total that is never spent, and the
//     total opens the steps below, big chapters and small comforts between.
//  2. Tasks build pieces. Each finished task is a step on the build he picked,
//     two when it was one of the day's three.
//  3. A good week (a clean block on 5 of its days) leaves a surprise.
//  4. Parts buy looks only: things for the room, clothes.
//  5. Four rooms have things of their own, opened by good days there: moving,
//     meals, sleep, brushing (src/lib/mini-me-rooms.ts).
//
// Everything earned waits as a present until it's opened, and opening it
// writes one "mini.reward_opened" event with what it took. Opened things are
// never lost. What he had before the fresh start stays in the event log and
// comes back with one "mini.start_set" event.
//
// Day totals are kept: a finished week is saved as one "mini.week_banked"
// event, so the page never reads a year of timers.
//
// Pure rules only. Loader: src/lib/mini-me-data.ts, service:
// src/lib/services/mini-me.ts.

import { BLOCK_MINUTES, type OldStationKey, type Purchase, type ShopItemKey } from "@/lib/mini-me-focus";
import { ROOM_ITEMS, ROOM_LADDERS, roomViews, type CareKey, type RoomView } from "@/lib/mini-me-rooms";

/** The day his room was emptied: everything counts from here. */
export const FRESH_START_DAY = "2026-12-25";

export const REWARD_OPENED_EVENT = "mini.reward_opened";
export const BUILD_SET_EVENT = "mini.build_set";
export const START_SET_EVENT = "mini.start_set";
export const WEEK_BANKED_EVENT = "mini.week_banked";

/** A chosen cap ("blocks-a-day" in src/lib/research.ts): a long day never beats a night's sleep. */
export const MAX_BLOCKS_A_DAY = 10;
export const MAX_BUILD_STEPS_A_DAY = 8;
/** Steps done while nothing is being built that carry into the next build. */
export const MAX_CARRY_STEPS = 3;
export const GOOD_WEEK_DAYS = 5;

export const PARTS = { block: 2, firstBlock: 3, task: 2, picked: 4, habit: 1, goodWeek: 40, comeback: 8, green: 5 } as const;

// ------------------------------------------------------------------ the room, step by step

export type StepKey =
  | "lamp"
  | "curtains"
  | "chart"
  | "desk"
  | "rug"
  | "plant"
  | "printer"
  | "bed"
  | "woodshop"
  | "pictures"
  | "garden"
  | "moving"
  | "leather"
  | "garage"
  | "studio"
  | "backyard"
  | "house";

export type Step = {
  key: StepKey;
  icon: string;
  name: string;
  /** Focus hours that open it. */
  hours: number;
  /** Big steps are chapters: a new thing he can do, or a new place. */
  chapter?: number;
  blurb: string;
  /** False while it still has to be modelled: it shows on the way ahead but can't be opened. */
  ready: boolean;
};

export const STEPS: Step[] = [
  { key: "lamp", icon: "💡", name: "A warm lamp", hours: 0.4, blurb: "Your first clean block turns the light on.", ready: true },
  { key: "curtains", icon: "🪟", name: "Curtains", hours: 2, blurb: "The window stops looking like moving day.", ready: true },
  { key: "chart", icon: "📈", name: "His progress chart", hours: 3.5, blurb: "He pins it over the boxes and keeps going.", ready: true },
  { key: "desk", icon: "🖥️", name: "A proper desk", hours: 5, chapter: 1, blurb: "The folding table goes. A real desk, a real chair, a big screen.", ready: true },
  { key: "rug", icon: "🟠", name: "The round rug", hours: 8, blurb: "Bare boards no more.", ready: true },
  { key: "plant", icon: "🪴", name: "The big corner plant", hours: 11, blurb: "Something alive in the corner.", ready: true },
  { key: "printer", icon: "🖨️", name: "The 3D printer", hours: 15, chapter: 2, blurb: "He can print now: a rocket, a tiny Arlo, a vase.", ready: true },
  { key: "bed", icon: "🛏️", name: "A made-up bed", hours: 22, blurb: "A headboard, a throw and two cushions.", ready: true },
  { key: "woodshop", icon: "🪚", name: "The woodshop corner", hours: 35, chapter: 3, blurb: "The boxes go. A real bench, a wall of tools, a vise.", ready: true },
  { key: "pictures", icon: "🖼️", name: "Pictures up the stairs", hours: 50, blurb: "Three frames on the way up to work.", ready: true },
  { key: "garden", icon: "🌿", name: "The window garden", hours: 70, chapter: 4, blurb: "Planters that grow with your streaks.", ready: false },
  { key: "moving", icon: "🚚", name: "Moving day", hours: 120, chapter: 5, blurb: "A bigger place with room to spare.", ready: false },
  { key: "leather", icon: "👜", name: "The leather bench", hours: 180, chapter: 6, blurb: "Cutting, stitching, a wallet that lasts.", ready: false },
  { key: "garage", icon: "🏠", name: "The garage workshop", hours: 260, chapter: 7, blurb: "Big tools, big builds.", ready: false },
  { key: "studio", icon: "🚀", name: "The Dash studio", hours: 350, chapter: 8, blurb: "A place for the company.", ready: false },
  { key: "backyard", icon: "🌳", name: "The backyard", hours: 450, chapter: 9, blurb: "Grass for Arlo.", ready: false },
  { key: "house", icon: "🏡", name: "The house", hours: 600, chapter: 10, blurb: "All of it, earned.", ready: false },
];

const stepBlocks = (step: Pick<Step, "hours">) => Math.max(1, Math.ceil((step.hours * 60) / BLOCK_MINUTES - 1e-6));

// ------------------------------------------------------------------ builds

export type BuildKey = "nightstand" | "book_shelf" | "made_rocket" | "made_arlo" | "made_vase" | "made_birdhouse" | "made_box" | "made_stool";
export type BuildPlace = "flatpack" | "printer" | "woodshop";
export type Build = { key: BuildKey; icon: string; name: string; short: string; steps: number; place: BuildPlace };

export const BUILDS: Build[] = [
  { key: "nightstand", icon: "🗄️", name: "a nightstand", short: "Nightstand", steps: 5, place: "flatpack" },
  { key: "book_shelf", icon: "📚", name: "a shelf for books and plants", short: "Shelf", steps: 10, place: "flatpack" },
  { key: "made_rocket", icon: "🚀", name: "a little rocket", short: "Little rocket", steps: 5, place: "printer" },
  { key: "made_arlo", icon: "🐕", name: "a tiny Arlo", short: "Tiny Arlo", steps: 10, place: "printer" },
  { key: "made_vase", icon: "🌼", name: "a flower vase", short: "Flower vase", steps: 15, place: "printer" },
  { key: "made_birdhouse", icon: "🐦", name: "a birdhouse", short: "Birdhouse", steps: 8, place: "woodshop" },
  { key: "made_box", icon: "📦", name: "a keepsake box", short: "Keepsake box", steps: 12, place: "woodshop" },
  { key: "made_stool", icon: "🪑", name: "a stool", short: "Stool", steps: 15, place: "woodshop" },
];

export const PLACE_LABEL: Record<BuildPlace, string> = {
  flatpack: "Flat-pack",
  printer: "3D printer",
  woodshop: "Woodshop",
};

export function isBuildKey(value: unknown): value is BuildKey {
  return typeof value === "string" && BUILDS.some((b) => b.key === value);
}

/** What he builds before anything was picked. */
export const FIRST_BUILD: BuildKey = "nightstand";

// ------------------------------------------------------------------ good weeks

export type GiftKey = "arlo_cushion" | "shoes" | "poster" | "parts";

/** What good weeks leave, in order; after these, parts. */
export const GIFTS: Array<{ key: GiftKey; icon: string; name: string; blurb: string }> = [
  { key: "arlo_cushion", icon: "🐕", name: "A cushion for Arlo", blurb: "No more folded blanket. He approves." },
  { key: "shoes", icon: "👟", name: "Running shoes", blurb: "By the door, ready to go." },
  { key: "poster", icon: "🚀", name: "The Dash poster", blurb: "Up on the wall where he works." },
];
const PARTS_GIFT = { key: "parts" as const, icon: "⚙️", name: `${PARTS.goodWeek} parts`, blurb: "A good week, paid out." };

export const giftFor = (openedGifts: number) => GIFTS[openedGifts] ?? PARTS_GIFT;

// ------------------------------------------------------------------ day totals

export type DayTally = {
  /** Local day, YYYY-MM-DD. */
  day: string;
  /** Clean blocks (not capped). */
  blocks: number;
  /** Tasks finished, and how many of them were among the day's three. */
  tasks: number;
  picked: number;
  habits: number;
  /** Good days for the rooms: which of these happened (src/lib/mini-me-rooms.ts). */
  care?: CareKey[];
  /** The day turned green (src/lib/day-score.ts). */
  green?: boolean;
};

const CARE_KEYS: CareKey[] = ROOM_LADDERS.map((l) => l.care);

const dateOf = (day: string) => new Date(`${day}T12:00:00`);
const keyOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export function addDays(day: string, n: number): string {
  const at = dateOf(day);
  at.setDate(at.getDate() + n);
  return keyOf(at);
}

/** The Monday of a day's week. */
export function mondayOf(day: string): string {
  const at = dateOf(day);
  return addDays(day, -((at.getDay() + 6) % 7));
}

/** Local midnight at the start of a day. */
export const startOfDayKey = (day: string) => new Date(`${day}T00:00:00`);

/** One line per day with anything on it, from the start day on. */
export function tallyDays(input: {
  blocks: Date[];
  tasks: Array<{ id: string | null; at: Date }>;
  habits: Date[];
  /** The three picked for each day. */
  picks: Map<string, readonly string[]>;
  /** Days (YYYY-MM-DD) you moved, ate, slept well and brushed. */
  care?: Partial<Record<CareKey, Iterable<string>>>;
  /** Green days (YYYY-MM-DD). */
  green?: Iterable<string>;
  from: string;
}): DayTally[] {
  const days = new Map<string, DayTally>();
  const at = (when: Date | string) => {
    const day = typeof when === "string" ? when : keyOf(when);
    if (day < input.from) return null;
    const row = days.get(day) ?? { day, blocks: 0, tasks: 0, picked: 0, habits: 0 };
    days.set(day, row);
    return row;
  };
  for (const block of input.blocks) {
    const row = at(block);
    if (row) row.blocks += 1;
  }
  for (const task of input.tasks) {
    const row = at(task.at);
    if (!row) continue;
    row.tasks += 1;
    if (task.id && input.picks.get(row.day)?.includes(task.id)) row.picked += 1;
  }
  for (const habit of input.habits) {
    const row = at(habit);
    if (row) row.habits += 1;
  }
  for (const key of CARE_KEYS) {
    for (const day of new Set(input.care?.[key] ?? [])) {
      const row = at(day);
      if (row) row.care = [...(row.care ?? []), key];
    }
  }
  for (const day of new Set(input.green ?? [])) {
    const row = at(day);
    if (row) row.green = true;
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

export const countedBlocks = (d: DayTally) => Math.min(MAX_BLOCKS_A_DAY, d.blocks);
/** Steps on a build that day: one per task, two for one of the day's three. */
export const buildSteps = (d: DayTally) => Math.min(MAX_BUILD_STEPS_A_DAY, d.tasks + d.picked);

export function partsForDay(d: DayTally): number {
  const blocks = countedBlocks(d);
  return (
    blocks * PARTS.block +
    (blocks > 0 ? PARTS.firstBlock : 0) +
    (d.tasks - d.picked) * PARTS.task +
    d.picked * PARTS.picked +
    d.habits * PARTS.habit +
    (d.green ? PARTS.green : 0)
  );
}

/** Whole days without a clean block that make the next one a comeback. */
export const COMEBACK_AFTER_DAYS = 2;

/**
 * The days a clean block came after two or more days without one, and how many
 * days it has been now. Any reason counts (a trip, a bad week, a day off):
 * coming back is what's paid for. The bonus stays under what two ordinary days
 * earn, so staying away never pays. The start of counting is where the first
 * gap begins.
 */
export function comebacks(days: DayTally[], today: string, start = FRESH_START_DAY): { days: string[]; daysOff: number; ready: boolean } {
  const gap = (from: string, to: string) => Math.round((startOfDayKey(to).getTime() - startOfDayKey(from).getTime()) / 86_400_000) - 1;
  const clean = [...new Set(days.filter((d) => d.blocks > 0 && d.day >= start && d.day <= today).map((d) => d.day))].sort();
  let last = addDays(start, -1);
  const back: string[] = [];
  for (const day of clean) {
    if (gap(last, day) >= COMEBACK_AFTER_DAYS) back.push(day);
    last = day;
  }
  const daysOff = last === today ? 0 : Math.max(0, gap(last, today));
  return { days: back, daysOff, ready: daysOff >= COMEBACK_AFTER_DAYS };
}

// ------------------------------------------------------------------ banked weeks

export type BankedWeek = { monday: string; days: DayTally[] };

/** Weeks saved so far, in order and without a gap: a missing one ends the run, so it gets counted live instead. */
export function bankedWeeks(events: Array<{ refId: string | null; meta: unknown }>, start = FRESH_START_DAY): BankedWeek[] {
  const byMonday = new Map<string, DayTally[]>();
  for (const event of events) {
    if (!event.refId || byMonday.has(event.refId)) continue;
    const days = (event.meta as { days?: unknown } | null)?.days;
    if (!Array.isArray(days)) continue;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
    byMonday.set(
      event.refId,
      days
        .filter((d): d is Record<string, unknown> => typeof d === "object" && d !== null && typeof (d as DayTally).day === "string")
        .map((d) => ({
          day: d.day as string,
          blocks: num(d.blocks),
          tasks: num(d.tasks),
          picked: num(d.picked),
          habits: num(d.habits),
          ...(Array.isArray(d.care) ? { care: CARE_KEYS.filter((key) => (d.care as unknown[]).includes(key)) } : {}),
          ...(d.green === true ? { green: true } : {}),
        })),
    );
  }
  const out: BankedWeek[] = [];
  for (let monday = mondayOf(start); byMonday.has(monday); monday = addDays(monday, 7)) {
    out.push({ monday, days: byMonday.get(monday)! });
  }
  return out;
}

/** The first day that still has to be read live. */
export function liveFrom(banked: BankedWeek[], start = FRESH_START_DAY): string {
  const last = banked[banked.length - 1];
  return last ? addDays(last.monday, 7) : start;
}

/** Finished weeks ready to save: over for two days, so late phone data and corrections are in. */
export function weeksToBank(banked: BankedWeek[], live: DayTally[], today: string, start = FRESH_START_DAY): BankedWeek[] {
  const out: BankedWeek[] = [];
  for (let monday = mondayOf(liveFrom(banked, start)); addDays(monday, 8) < today; monday = addDays(monday, 7)) {
    const end = addDays(monday, 7);
    out.push({ monday, days: live.filter((d) => d.day >= monday && d.day < end) });
  }
  return out;
}

// ------------------------------------------------------------------ everything together

export type RewardKind = "step" | "gift" | "build" | "room";

export type OpenedReward = {
  /** Step key, build key, room item key, or "gift-<monday>". */
  key: string;
  kind: RewardKind;
  at: Date;
  /** For a gift: what was in it. */
  item: GiftKey | null;
  /** What it took: "15 h of focus over 9 days, 21 tasks done". */
  receipt: string | null;
};

export function openedFromEvents(events: Array<{ refId: string | null; meta: unknown; at: Date }>): OpenedReward[] {
  const seen = new Set<string>();
  const out: OpenedReward[] = [];
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const meta = (event.meta ?? {}) as { kind?: unknown; item?: unknown; receipt?: unknown };
    if (!event.refId || seen.has(event.refId)) continue;
    if (meta.kind !== "step" && meta.kind !== "gift" && meta.kind !== "build" && meta.kind !== "room") continue;
    seen.add(event.refId);
    const item = meta.item === "parts" || GIFTS.some((g) => g.key === meta.item) ? (meta.item as GiftKey) : null;
    out.push({ key: event.refId, kind: meta.kind, at: event.at, item, receipt: typeof meta.receipt === "string" ? meta.receipt : null });
  }
  return out;
}

export type BuildPick = { key: BuildKey; base: number };

export function buildPickFromEvents(events: Array<{ meta: unknown; at: Date }>): BuildPick {
  const newest = [...events].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  const meta = (newest?.meta ?? {}) as { build?: unknown; base?: unknown };
  if (!isBuildKey(meta.build)) return { key: FIRST_BUILD, base: 0 };
  return { key: meta.build, base: typeof meta.base === "number" && meta.base >= 0 ? meta.base : 0 };
}

export type StartMode = "fresh" | "before";

export function startModeFromEvents(events: Array<{ meta: unknown; at: Date }>): StartMode {
  const newest = [...events].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  return (newest?.meta as { mode?: unknown } | null | undefined)?.mode === "before" ? "before" : "fresh";
}

/** Something earned that he hasn't opened yet. */
export type ReadyReward = {
  key: string;
  kind: RewardKind;
  icon: string;
  /** What the present says before it's opened (a good week keeps its secret). */
  title: string;
  /** What's inside, for the reveal and the event. */
  item: GiftKey | null;
  receipt: string;
};

export type StepView = Step & {
  state: "open" | "ready" | "next" | "later" | "making";
  hoursLeft: number;
  openedAt: Date | null;
  receipt: string | null;
};

export type BuildView = Build & { state: "built" | "open" | "locked"; lockedBy: string | null };

export type EarningView = {
  mode: StartMode;
  /** Focus so far, in hours (whole clean blocks). */
  hours: number;
  blocks: number;
  blocksToday: number;
  /** More clean blocks today would add nothing. */
  dayFull: boolean;
  /** Days with at least one clean block. */
  focusDays: number;
  tasks: number;
  ready: ReadyReward[];
  steps: StepView[];
  /** The next step he hasn't reached and how far along the way from the last one he is. */
  next: (Step & { hoursLeft: number; blocksLeft: number; pct: number; soon: string | null }) | null;
  /** The next big step, when it isn't `next`. */
  nextChapter: (Step & { hoursLeft: number }) | null;
  /** The build under way; null when he has to pick one. */
  build: (Build & { done: number; left: number; pct: number; finished: boolean }) | null;
  builds: BuildView[];
  /** All steps ever, for the pick event's base. */
  stepsTotal: number;
  nextBuildBase: number;
  /** `ready`: the next clean block pays the comeback bonus. `today`: it was paid today. */
  comeback: { ready: boolean; today: boolean };
  week: { days: number; need: number; until: string; earned: boolean };
  /** The rooms that grow from their own good days. */
  rooms: RoomView[];
  parts: number;
  owned: ShopItemKey[];
  /** Everything in his room: step, build and gift keys. */
  has: string[];
  scrapbook: Array<{ key: string; icon: string; name: string; at: Date; receipt: string | null }>;
  /** Things bought before the fresh start, packed away. */
  packedAway: number;
};

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "6 h 40 m", "25 m", "15 h". */
export function hoursLabel(hours: number): string {
  const minutes = Math.max(0, Math.round(hours * 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} m`;
  return m === 0 || h >= 20 ? `${h} h` : `${h} h ${m} m`;
}

const hoursOf = (blocks: number) => (blocks * BLOCK_MINUTES) / 60;

/** The week a day counts toward. The first days before a Monday join the first full week. */
export function goodWeekOf(day: string, start = FRESH_START_DAY): string {
  const monday = mondayOf(day);
  return monday < start ? addDays(monday, 7) : monday;
}

/** Days a week needs: five, one fewer for each rest day taken. */
export function goodWeekNeed(restDays: number): number {
  return Math.max(2, GOOD_WEEK_DAYS - restDays);
}

/** "about 4 days" at his pace over the last two weeks; null before there's enough to go on. */
export function soonLabel(hoursLeft: number, days: DayTally[], today: string, start = FRESH_START_DAY): string | null {
  const from = addDays(today, -14) < start ? start : addDays(today, -14);
  const span = Math.round((dateOf(today).getTime() - dateOf(from).getTime()) / 86_400_000);
  if (span < 3) return null;
  const recent = days.filter((d) => d.day >= from && d.day < today);
  const perDay = hoursOf(recent.reduce((sum, d) => sum + countedBlocks(d), 0)) / span;
  if (perDay <= 0) return null;
  const n = Math.max(1, Math.ceil(hoursLeft / perDay));
  if (n === 1) return "about a day";
  if (n < 14) return `about ${n} days`;
  const weeks = Math.round(n / 7);
  return weeks <= 9 ? `about ${weeks} weeks` : `about ${Math.round(n / 30)} months`;
}

export function deriveEarning(input: {
  now: Date;
  /** Every day since the start: banked weeks plus the live days. */
  days: DayTally[];
  opened: OpenedReward[];
  purchases: Purchase[];
  pick: BuildPick;
  mode: StartMode;
  restDays: ReadonlySet<string>;
  start?: string;
}): EarningView {
  const start = input.start ?? FRESH_START_DAY;
  const today = keyOf(input.now);
  const days = input.days.filter((d) => d.day >= start);
  const blocks = days.reduce((sum, d) => sum + countedBlocks(d), 0);
  const hours = hoursOf(blocks);
  const focusDays = days.filter((d) => d.blocks > 0).length;
  const tasks = days.reduce((sum, d) => sum + d.tasks, 0);
  const openedBy = new Map(input.opened.map((o) => [o.key, o]));
  const receipt = `${hoursLabel(hours)} of focus over ${plural(focusDays, "day")}${tasks > 0 ? `, ${plural(tasks, "task")} done` : ""}`;

  // Steps: reached by hours, open once he opens them.
  const nextStep = STEPS.find((s) => !openedBy.has(s.key) && blocks < stepBlocks(s)) ?? null;
  const steps: StepView[] = STEPS.map((step) => {
    const opened = openedBy.get(step.key);
    const reached = blocks >= stepBlocks(step);
    return {
      ...step,
      state: opened ? "open" : reached ? (step.ready ? "ready" : "making") : step === nextStep ? "next" : "later",
      hoursLeft: Math.max(0, hoursOf(stepBlocks(step) - blocks)),
      openedAt: opened?.at ?? null,
      receipt: opened?.receipt ?? null,
    };
  });

  const ready: ReadyReward[] = steps
    .filter((s) => s.state === "ready")
    .map((s) => ({ key: s.key, kind: "step" as const, icon: s.icon, title: s.name, item: null, receipt }));

  // The build he's on.
  const stepsTotal = days.reduce((sum, d) => sum + buildSteps(d), 0);
  const picked = BUILDS.find((b) => b.key === input.pick.key)!;
  const done = Math.max(0, Math.min(picked.steps, stepsTotal - input.pick.base));
  const onBench = !openedBy.has(picked.key);
  const build = onBench
    ? { ...picked, done, left: picked.steps - done, pct: Math.round((done / picked.steps) * 100), finished: done >= picked.steps }
    : null;
  if (build?.finished) {
    ready.push({ key: build.key, kind: "build", icon: build.icon, title: build.short, item: null, receipt: `${plural(build.steps, "build step")} from finished tasks` });
  }
  const spare = Math.max(0, stepsTotal - (input.pick.base + picked.steps));
  const nextBuildBase = stepsTotal - Math.min(MAX_CARRY_STEPS, spare);
  const builds: BuildView[] = BUILDS.map((b) => {
    const locked = (b.place === "printer" && !openedBy.has("printer")) || (b.place === "woodshop" && !openedBy.has("woodshop"));
    return {
      ...b,
      state: openedBy.has(b.key) ? "built" : locked ? "locked" : "open",
      lockedBy: locked ? (b.place === "printer" ? "Opens with the 3D printer" : "Opens with the woodshop") : null,
    };
  });

  // Good weeks.
  const byWeek = new Map<string, number>();
  for (const d of days) {
    if (d.blocks > 0) byWeek.set(goodWeekOf(d.day, start), (byWeek.get(goodWeekOf(d.day, start)) ?? 0) + 1);
  }
  const restIn = (week: string) => [...input.restDays].filter((d) => d >= start && goodWeekOf(d, start) === week).length;
  const giftsOpened = input.opened.filter((o) => o.kind === "gift").length;
  let inLine = giftsOpened;
  for (const [week, count] of [...byWeek].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const key = `gift-${week}`;
    if (count < goodWeekNeed(restIn(week)) || openedBy.has(key)) continue;
    const gift = giftFor(inLine);
    inLine += 1;
    ready.push({ key, kind: "gift", icon: "🎁", title: "A good week", item: gift.key, receipt: `A clean block on ${plural(count, "day")} of one week` });
  }
  const thisWeek = goodWeekOf(today, start);
  const weekDays = byWeek.get(thisWeek) ?? 0;
  const need = goodWeekNeed(restIn(thisWeek));

  // Rooms that grow from their own good days.
  const careDays = Object.fromEntries(CARE_KEYS.map((key) => [key, days.filter((d) => d.care?.includes(key)).length])) as Record<CareKey, number>;
  const rooms = roomViews(careDays, new Set(openedBy.keys()));
  for (const room of rooms) {
    const { unit } = ROOM_LADDERS.find((l) => l.room === room.room)!;
    for (const item of room.items) {
      if (item.state !== "ready") continue;
      ready.push({ key: item.key, kind: "room", icon: item.icon, title: item.name, item: null, receipt: `${item.days} ${unit.many}` });
    }
  }

  // Parts, and what's his.
  const sinceStart = input.purchases.filter((p) => p.at >= startOfDayKey(start));
  const before = input.purchases.filter((p) => p.at < startOfDayKey(start));
  const comeback = comebacks(days, today, start);
  const partsGifts = input.opened.filter((o) => o.kind === "gift" && o.item === "parts").length;
  const earned = days.reduce((sum, d) => sum + partsForDay(d), 0) + partsGifts * PARTS.goodWeek + comeback.days.length * PARTS.comeback;
  const parts = Math.max(0, earned - sinceStart.reduce((sum, p) => sum + p.cost, 0));
  const isLook = (item: ShopItemKey | OldStationKey): item is ShopItemKey => item !== "printer" && item !== "woodshop";
  const mine = input.mode === "before" ? [...before, ...sinceStart] : sinceStart;
  const owned = [...new Set(mine.map((p) => p.item).filter(isLook))];

  const has = new Set<string>();
  for (const o of input.opened) has.add(o.kind === "gift" ? (o.item ?? "parts") : o.key);
  has.delete("parts");
  if (input.mode === "before") {
    // Everything the room came with, the comforts his level had opened, and the stations he'd bought.
    for (const key of ["lamp", "curtains", "chart", "desk", "rug", "plant", "bench", "bed", "pictures", "nightstand", "book_shelf", "arlo_cushion", "shoes", "poster"]) has.add(key);
    for (const station of ["printer", "woodshop"] as const) {
      if (!before.some((p) => p.item === station)) continue;
      has.add(station);
      for (const b of BUILDS) if (b.place === station) has.add(b.key);
    }
  }

  const prevBlocks = Math.max(0, ...STEPS.map(stepBlocks).filter((b) => b <= blocks));
  const next = nextStep
    ? {
        ...nextStep,
        hoursLeft: hoursOf(stepBlocks(nextStep) - blocks),
        blocksLeft: stepBlocks(nextStep) - blocks,
        pct: Math.round(((blocks - prevBlocks) / Math.max(1, stepBlocks(nextStep) - prevBlocks)) * 100),
        soon: soonLabel(hoursOf(stepBlocks(nextStep) - blocks), days, today, start),
      }
    : null;
  const chapter = STEPS.find((s) => s.chapter && !openedBy.has(s.key) && blocks < stepBlocks(s)) ?? null;

  const scrapbook = input.opened
    .map((o) => {
      const step = STEPS.find((s) => s.key === o.key);
      const made = BUILDS.find((b) => b.key === o.key);
      const own = ROOM_ITEMS.find((i) => i.key === o.key);
      const gift = o.kind === "gift" ? [...GIFTS, PARTS_GIFT].find((g) => g.key === o.item) : null;
      const thing = step ?? own ?? (made ? { icon: made.icon, name: made.short } : gift);
      return thing ? { key: o.key, icon: thing.icon, name: thing.name, at: o.at, receipt: o.receipt } : null;
    })
    .filter((row) => row !== null)
    .reverse();

  const blocksToday = days.find((d) => d.day === today)?.blocks ?? 0;
  return {
    mode: input.mode,
    hours,
    blocks,
    blocksToday,
    dayFull: blocksToday >= MAX_BLOCKS_A_DAY,
    focusDays,
    tasks,
    ready,
    steps,
    next,
    nextChapter: chapter && chapter.key !== next?.key ? { ...chapter, hoursLeft: hoursOf(stepBlocks(chapter) - blocks) } : null,
    build,
    builds,
    stepsTotal,
    nextBuildBase,
    rooms,
    comeback: { ready: comeback.ready, today: comeback.days.includes(today) },
    week: { days: weekDays, need, until: addDays(thisWeek, 6), earned: weekDays >= need },
    parts,
    owned,
    has: [...has],
    scrapbook,
    packedAway: before.length,
  };
}

/** What a reveal shows once a present is open. */
export function revealOf(reward: Pick<ReadyReward, "key" | "kind" | "item">): { icon: string; name: string; blurb: string; thing: string } {
  if (reward.kind === "step") {
    const step = STEPS.find((s) => s.key === reward.key);
    if (step) return { icon: step.icon, name: step.name, blurb: step.blurb, thing: step.key };
  }
  if (reward.kind === "build") {
    const build = BUILDS.find((b) => b.key === reward.key);
    if (build) return { icon: build.icon, name: build.short, blurb: `He finished ${build.name}. You built it, a task at a time.`, thing: build.key };
  }
  if (reward.kind === "room") {
    const own = ROOM_ITEMS.find((i) => i.key === reward.key);
    if (own) return { icon: own.icon, name: own.name, blurb: own.blurb, thing: own.key };
  }
  const gift = [...GIFTS, PARTS_GIFT].find((g) => g.key === reward.item) ?? PARTS_GIFT;
  return { icon: gift.icon, name: gift.name, blurb: gift.blurb, thing: gift.key };
}
