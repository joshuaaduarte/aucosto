// Mini Josh's focus project and parts shop (Josh, 2026-12-19: borrow Focus
// Friend's loop, keep everything original).
//
// While a focus timer runs he builds a little drone at his bench. Every 25
// minutes in a row without opening a watched app finishes one and earns 5
// parts. Opening a watched app mid-timer makes him drop the drone he was
// building: that stretch earns nothing and he starts a new one when the app
// closes. When the timer ends normally the drone in progress still counts,
// 1 part per 5 minutes. Getting things done earns parts too: 2 for each task
// finished and 1 for each habit done that day (Josh, 2026-12-20: "complete
// tasks and do things that can allow me to build the environment he can
// use"). Parts build stations (a 3D printer, a woodshop) and buy things for
// his room and outfits; a purchase is one "mini.item_bought" event, so
// nothing here needs a table. Once a station is built, every task or habit
// done after that counts toward the next thing he makes there.
//
// Pure rules only. Loader: src/lib/mini-me-data.ts, service:
// src/lib/services/mini-me.ts.

export const DRONE_MINUTES = 25;
export const PARTS_PER_DRONE = 5;
export const MINUTES_PER_PART = 5;
/** How far back sessions count toward parts. */
export const FOCUS_LOOKBACK_DAYS = 30;
/** Timers shorter than this aren't a focus session. */
export const MIN_SESSION_MINUTES = 10;
export const ITEM_BOUGHT_EVENT = "mini.item_bought";
export const PARTS_PER_TASK = 2;
export const PARTS_PER_HABIT = 1;

/** Categories that aren't focus: living, moving, resting. Everything else is. */
const NOT_FOCUS = new Set([
  "eating",
  "cooking",
  "dishes",
  "chores",
  "bathroom",
  "shower",
  "commute",
  "errands",
  "exercise",
  "social",
  "entertainment",
  "rest",
  "sleep",
]);

export function isFocusCategory(category: string | null | undefined): boolean {
  return !NOT_FOCUS.has((category ?? "").trim().toLowerCase());
}

export type FocusEntry = { start: Date; end: Date | null; category: string | null };
export type AppStretch = { app: string; start: Date; end: Date };

export type SessionResult = {
  parts: number;
  drones: number;
  drops: number;
  /** Running session only: minutes into the drone on the bench now. */
  buildMinutes: number | null;
  /** Running session only: start of the current drone (after the last drop). */
  buildStart: Date | null;
  /** The last watched-app open that made him drop a drone, if any. */
  lastDrop: { app: string; at: Date } | null;
};

const MIN = 60_000;

/** Parts, drones and drops for one timer, given watched-app use. */
export function scoreSession(entry: FocusEntry, apps: AppStretch[], now: Date): SessionResult {
  const start = entry.start.getTime();
  const running = entry.end === null;
  const end = (entry.end ?? now).getTime();
  const inside = apps
    .filter((a) => a.end.getTime() > start && a.start.getTime() < end)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  let parts = 0;
  let drones = 0;
  let drops = 0;
  let lastDrop: SessionResult["lastDrop"] = null;
  let cursor = start;
  for (const app of inside) {
    const open = Math.max(app.start.getTime(), start);
    const stretch = (open - cursor) / MIN;
    if (stretch > 0) {
      const done = Math.floor(stretch / DRONE_MINUTES);
      drones += done;
      parts += done * PARTS_PER_DRONE;
      if (stretch - done * DRONE_MINUTES >= 1) drops += 1;
    }
    if (open >= cursor) lastDrop = { app: app.app, at: new Date(open) };
    cursor = Math.max(cursor, Math.min(app.end.getTime(), end));
  }
  const tail = Math.max(0, (end - cursor) / MIN);
  const tailDrones = Math.floor(tail / DRONE_MINUTES);
  drones += tailDrones;
  if (running) {
    parts += tailDrones * PARTS_PER_DRONE;
    return {
      parts,
      drones,
      drops,
      buildMinutes: tail - tailDrones * DRONE_MINUTES,
      buildStart: new Date(cursor + tailDrones * DRONE_MINUTES * MIN),
      lastDrop,
    };
  }
  parts += Math.floor(tail / MINUTES_PER_PART);
  return { parts, drones, drops, buildMinutes: null, buildStart: null, lastDrop };
}

export type ShopItemKey =
  | "printer"
  | "woodshop"
  | "drone_shelf"
  | "headphones"
  | "beanie"
  | "fairy_lights"
  | "bean_bag"
  | "telescope"
  | "fit_denim"
  | "fit_flannel"
  | "fit_varsity"
  | "fit_suit";

export type ShopItem = {
  key: ShopItemKey;
  icon: string;
  name: string;
  cost: number;
  kind: "station" | "room" | "outfit" | "fit";
  blurb: string;
};

export const SHOP_ITEMS: ShopItem[] = [
  { key: "printer", icon: "🖨️", name: "3D printer", cost: 40, kind: "station", blurb: "He prints little things for his shelf." },
  { key: "woodshop", icon: "🪚", name: "Woodshop", cost: 60, kind: "station", blurb: "Tools and a vise: he builds things from wood." },
  { key: "drone_shelf", icon: "🛸", name: "Drone shelf", cost: 25, kind: "room", blurb: "Shows off the drones you've built." },
  { key: "headphones", icon: "🎧", name: "Headphones", cost: 30, kind: "outfit", blurb: "On his ears for deep work." },
  { key: "beanie", icon: "🧶", name: "Knit beanie", cost: 35, kind: "outfit", blurb: "A warm hat for cold Fremont mornings." },
  { key: "fairy_lights", icon: "✨", name: "Fairy lights", cost: 45, kind: "room", blurb: "Warm lights strung along the wall." },
  { key: "bean_bag", icon: "🛋️", name: "Bean bag", cost: 60, kind: "room", blurb: "His reading spot." },
  { key: "telescope", icon: "🔭", name: "Telescope", cost: 80, kind: "room", blurb: "Pointed at the window for the stars." },
  { key: "fit_denim", icon: "👖", name: "Denim jacket", cost: 30, kind: "fit", blurb: "Light wash, white collar." },
  { key: "fit_flannel", icon: "🌲", name: "Green flannel", cost: 35, kind: "fit", blurb: "Weekend-in-the-woods shirt." },
  { key: "fit_varsity", icon: "🏈", name: "Varsity jacket", cost: 45, kind: "fit", blurb: "Red with cream trim." },
  { key: "fit_suit", icon: "👔", name: "Navy suit", cost: 70, kind: "fit", blurb: "For the big meetings." },
];

export function isShopItemKey(value: unknown): value is ShopItemKey {
  return typeof value === "string" && SHOP_ITEMS.some((item) => item.key === value);
}

export type Purchase = { item: ShopItemKey; cost: number; at: Date };

/** Purchases from "mini.item_bought" events; each item counts once. */
export function purchasesFromEvents(events: Array<{ meta: unknown; at: Date }>): Purchase[] {
  const seen = new Set<string>();
  const out: Purchase[] = [];
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const meta = (event.meta ?? {}) as { item?: unknown; cost?: unknown };
    if (!isShopItemKey(meta.item) || seen.has(meta.item)) continue;
    seen.add(meta.item);
    out.push({ item: meta.item, cost: typeof meta.cost === "number" ? meta.cost : 0, at: event.at });
  }
  return out;
}

export type FocusView = {
  /** A focus timer is running and nothing watched is open right now. */
  building: boolean;
  /** A watched app is open while a focus timer runs. */
  distracted: boolean;
  buildMinutes: number;
  /** Epoch ms when the drone on the bench was started (client ticks from it). */
  buildStartMs: number | null;
  /** The current timer's last drop, if any. */
  lastDrop: { app: string; at: Date } | null;
  timerLabel: string | null;
  dronesBuilt: number;
  partsEarned: number;
  /** Of partsEarned: from focus timers, and from tasks and habits done. */
  partsFromFocus: number;
  partsFromDone: number;
  partsSpent: number;
  parts: number;
  owned: ShopItemKey[];
  shop: Array<ShopItem & { owned: boolean; affordable: boolean }>;
};

export function deriveFocus(input: {
  now: Date;
  entries: Array<FocusEntry & { label: string }>;
  apps: AppStretch[];
  purchases: Purchase[];
  /** Tasks finished and habit-days done inside the lookback. */
  done?: { tasks: number; habits: number };
}): FocusView {
  const { now, apps } = input;
  let partsEarned = 0;
  let dronesBuilt = 0;
  let running: (SessionResult & { label: string }) | null = null;
  for (const entry of input.entries) {
    if (!isFocusCategory(entry.category)) continue;
    const end = entry.end ?? now;
    const minutes = (end.getTime() - entry.start.getTime()) / MIN;
    if (entry.end !== null && minutes < MIN_SESSION_MINUTES) continue;
    const result = scoreSession(entry, apps, now);
    partsEarned += result.parts;
    dronesBuilt += result.drones;
    if (entry.end === null) running = { ...result, label: entry.label };
  }
  const openNow = apps.some((a) => a.start <= now && a.end >= now);
  const distracted = running !== null && openNow;
  const partsFromFocus = partsEarned;
  const partsFromDone = (input.done?.tasks ?? 0) * PARTS_PER_TASK + (input.done?.habits ?? 0) * PARTS_PER_HABIT;
  partsEarned += partsFromDone;
  const partsSpent = input.purchases.reduce((sum, p) => sum + p.cost, 0);
  const parts = Math.max(0, partsEarned - partsSpent);
  const owned = input.purchases.map((p) => p.item);
  return {
    building: running !== null && !openNow,
    distracted,
    buildMinutes: running && !openNow ? Math.max(0, running.buildMinutes ?? 0) : 0,
    buildStartMs: running && !openNow && running.buildStart ? running.buildStart.getTime() : null,
    lastDrop: running?.lastDrop ?? null,
    timerLabel: running?.label ?? null,
    dronesBuilt,
    partsEarned,
    partsFromFocus,
    partsFromDone,
    partsSpent,
    parts,
    owned,
    shop: SHOP_ITEMS.map((item) => ({
      ...item,
      owned: owned.includes(item.key),
      affordable: parts >= item.cost,
    })),
  };
}

export const NO_FOCUS: FocusView = deriveFocus({ now: new Date(0), entries: [], apps: [], purchases: [] });

// ------------------------------------------------------------------ made things

export type MadeKey = "made_rocket" | "made_arlo" | "made_vase" | "made_birdhouse" | "made_box" | "made_stool";

export type MadeThing = { key: MadeKey; name: string; icon: string; after: number };

/** What each station makes, in order, and after how many things done since it was built. */
export const STATION_MAKES: Record<"printer" | "woodshop", MadeThing[]> = {
  printer: [
    { key: "made_rocket", name: "a little rocket", icon: "🚀", after: 3 },
    { key: "made_arlo", name: "a tiny Arlo", icon: "🐕", after: 10 },
    { key: "made_vase", name: "a flower vase", icon: "🌼", after: 25 },
  ],
  woodshop: [
    { key: "made_birdhouse", name: "a birdhouse", icon: "🐦", after: 3 },
    { key: "made_box", name: "a keepsake box", icon: "📦", after: 10 },
    { key: "made_stool", name: "a stool", icon: "🪑", after: 25 },
  ],
};

export type StationWork = {
  station: "printer" | "woodshop";
  built: boolean;
  /** Tasks and habits done since it was built. */
  done: number;
  made: MadeThing[];
  /** What it's on now, or null when everything is made (or not built). */
  making: (MadeThing & { left: number }) | null;
};

/**
 * What the printer and woodshop have made: every task finished or habit
 * done after a station is built counts toward its next thing. `doneAt` are
 * the times of those (one per task, one per habit per day).
 */
export function deriveWorkshop(purchases: Purchase[], doneAt: Date[]): StationWork[] {
  return (["printer", "woodshop"] as const).map((station) => {
    const bought = purchases.find((p) => p.item === station);
    if (!bought) return { station, built: false, done: 0, made: [], making: null };
    const done = doneAt.filter((at) => at.getTime() >= bought.at.getTime()).length;
    const list = STATION_MAKES[station];
    const made = list.filter((thing) => done >= thing.after);
    const next = list.find((thing) => done < thing.after) ?? null;
    return { station, built: true, done, made, making: next ? { ...next, left: next.after - done } : null };
  });
}

/** One count per task and one per habit per day, from do.completed / habit.logged events. */
export function doneMoments(
  tasks: Array<{ refId: string | null; at: Date }>,
  habits: Array<{ refId: string | null; at: Date }>,
  dayKey: (at: Date) => string,
): { tasks: Date[]; habits: Date[] } {
  const firstBy = (rows: Array<{ refId: string | null; at: Date }>, key: (r: { refId: string | null; at: Date }) => string) => {
    const seen = new Map<string, Date>();
    for (const row of rows) {
      const k = key(row);
      const prev = seen.get(k);
      if (!prev || row.at < prev) seen.set(k, row.at);
    }
    return [...seen.values()];
  };
  return {
    tasks: firstBy(tasks, (r) => r.refId ?? `t${r.at.getTime()}`),
    habits: firstBy(habits, (r) => `${r.refId ?? "h"}|${dayKey(r.at)}`),
  };
}

// ------------------------------------------------------------------ fits

export const FIT_WORN_EVENT = "mini.fit_worn";

/** Bought fits by their everyday name (what the routine and scene call them). */
export const FIT_OF_ITEM: Partial<Record<ShopItemKey, "denim" | "flannel" | "varsity" | "suit">> = {
  fit_denim: "denim",
  fit_flannel: "flannel",
  fit_varsity: "varsity",
  fit_suit: "suit",
};

export type WornFit = "everyday" | "denim" | "flannel" | "varsity" | "suit";

/** The fit he wears day to day: the newest pick he owns, else his usual jacket. */
export function wornFit(events: Array<{ meta: unknown; at: Date }>, owned: readonly ShopItemKey[]): WornFit {
  const newest = [...events].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  const fit = (newest?.meta as { fit?: unknown } | undefined)?.fit;
  if (fit === "everyday") return "everyday";
  for (const [item, name] of Object.entries(FIT_OF_ITEM)) {
    if (name === fit && owned.includes(item as ShopItemKey)) return name;
  }
  return "everyday";
}
