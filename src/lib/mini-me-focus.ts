// Mini Josh's focus blocks, parts shop and clothes. A block is 25 clean
// minutes on a live timer: no watched app opened, before 9:30 PM. While one
// is under way he builds a little drone; opening a watched app makes him
// drop it, and that one block is lost, nothing else. What blocks, tasks and
// habits add up to (his room, the builds, the parts) is in
// src/lib/mini-me-earning.ts.
//
// Pure rules only. Loader: src/lib/mini-me-data.ts, service:
// src/lib/services/mini-me.ts.

export const BLOCK_MINUTES = 25;
/** A timer started now but marked as begun up to this much earlier still counts from then. */
export const LIVE_GRACE_MINUTES = 10;
/** Two focus timers this close together are one stretch (switching what you're on isn't a break). */
export const JOIN_GAP_MINUTES = 2;
/** Nothing is earned from 9:30 PM to 4:30 AM: his bedtime (and Josh's sleep target). */
export const NIGHT_FROM_MINUTE = 21 * 60 + 30;
export const NIGHT_TO_MINUTE = 4 * 60 + 30;
export const ITEM_BOUGHT_EVENT = "mini.item_bought";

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

export type FocusEntry = {
  start: Date;
  end: Date | null;
  category: string | null;
  /** When the entry was made. Time typed in afterwards doesn't count. */
  createdAt: Date;
};
export type AppStretch = { app: string; start: Date; end: Date };

const MIN = 60_000;

/** When an entry starts counting: its start if it was a live timer, else from when it was made. Null = typed in later. */
export function countsFrom(entry: Pick<FocusEntry, "start" | "end" | "createdAt">): Date | null {
  const late = entry.createdAt.getTime() - entry.start.getTime();
  const from = late <= LIVE_GRACE_MINUTES * MIN ? entry.start : entry.createdAt;
  if (entry.end && entry.end.getTime() <= from.getTime()) return null;
  return from;
}

/** True between 9:30 PM and 4:30 AM. */
export function isNight(at: Date): boolean {
  const minute = at.getHours() * 60 + at.getMinutes();
  return minute >= NIGHT_FROM_MINUTE || minute < NIGHT_TO_MINUTE;
}

/** The daytime parts of a stretch of time. */
function daytime(start: number, end: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  while (day.getTime() < end) {
    const from = new Date(day);
    from.setHours(0, NIGHT_TO_MINUTE, 0, 0);
    const to = new Date(day);
    to.setHours(0, NIGHT_FROM_MINUTE, 0, 0);
    const a = Math.max(start, from.getTime());
    const b = Math.min(end, to.getTime());
    if (b > a) out.push([a, b]);
    day.setDate(day.getDate() + 1);
  }
  return out;
}

export type Drop = { app: string; at: Date };

export type CleanTime = {
  /** When each clean block was finished. */
  blocks: Date[];
  /** Blocks lost to a watched app, by when it opened. */
  drops: Drop[];
  /** The block under way when a timer is running and nothing watched is open: when it began. */
  current: Date | null;
};

/** Every clean block in these entries. Watched-app use ends the block it lands in; the next starts when the app closes. */
export function cleanBlocks(entries: FocusEntry[], apps: AppStretch[], now: Date): CleanTime {
  const spans: Array<{ start: number; end: number; running: boolean }> = [];
  const live = entries
    .filter((e) => isFocusCategory(e.category))
    .map((e) => ({ from: countsFrom(e), end: Math.min((e.end ?? now).getTime(), now.getTime()), running: e.end === null }))
    .filter((e): e is { from: Date; end: number; running: boolean } => e.from !== null && e.end > e.from.getTime())
    .sort((a, b) => a.from.getTime() - b.from.getTime());
  for (const e of live) {
    const last = spans[spans.length - 1];
    if (last && e.from.getTime() - last.end <= JOIN_GAP_MINUTES * MIN) {
      last.end = Math.max(last.end, e.end);
      last.running = last.running || e.running;
    } else spans.push({ start: e.from.getTime(), end: e.end, running: e.running });
  }
  const uses = [...apps].sort((a, b) => a.start.getTime() - b.start.getTime());
  const blocks: Date[] = [];
  const drops: Drop[] = [];
  let current: Date | null = null;
  for (const span of spans) {
    for (const [start, end] of daytime(span.start, span.end)) {
      let cursor = start;
      const finish = (until: number) => {
        while (until - cursor >= BLOCK_MINUTES * MIN) {
          cursor += BLOCK_MINUTES * MIN;
          blocks.push(new Date(cursor));
        }
      };
      for (const use of uses) {
        if (use.end.getTime() <= start || use.start.getTime() >= end) continue;
        const open = Math.max(use.start.getTime(), start);
        if (open > cursor) finish(open);
        if (open - cursor >= MIN) drops.push({ app: use.app, at: new Date(open) });
        cursor = Math.max(cursor, Math.min(use.end.getTime(), end));
      }
      finish(end);
      if (span.running && end === now.getTime() && !uses.some((u) => u.start <= now && u.end >= now)) current = new Date(cursor);
    }
  }
  return { blocks, drops, current };
}

export type ShopItemKey =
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

/** Stations he could buy before the fresh start; now focus hours open them. */
export type OldStationKey = "printer" | "woodshop";

export type ShopItem = {
  key: ShopItemKey;
  icon: string;
  name: string;
  cost: number;
  kind: "room" | "outfit" | "fit";
  blurb: string;
};

/** Parts only ever buy looks. Prices are sized so a steady week (about 110 parts) buys one thing. */
export const SHOP_ITEMS: ShopItem[] = [
  { key: "drone_shelf", icon: "🛸", name: "Drone shelf", cost: 100, kind: "room", blurb: "Shows off the drones you've built." },
  { key: "headphones", icon: "🎧", name: "Headphones", cost: 120, kind: "outfit", blurb: "On his ears for deep work." },
  { key: "beanie", icon: "🧶", name: "Knit beanie", cost: 140, kind: "outfit", blurb: "A warm hat for cold Fremont mornings." },
  { key: "fairy_lights", icon: "✨", name: "Fairy lights", cost: 180, kind: "room", blurb: "Warm lights strung along the wall." },
  { key: "bean_bag", icon: "🛋️", name: "Bean bag", cost: 240, kind: "room", blurb: "His reading spot." },
  { key: "telescope", icon: "🔭", name: "Telescope", cost: 320, kind: "room", blurb: "Pointed at the window for the stars." },
  { key: "fit_denim", icon: "👖", name: "Denim jacket", cost: 120, kind: "fit", blurb: "Light wash, white collar." },
  { key: "fit_flannel", icon: "🌲", name: "Green flannel", cost: 140, kind: "fit", blurb: "Weekend-in-the-woods shirt." },
  { key: "fit_varsity", icon: "🏈", name: "Varsity jacket", cost: 180, kind: "fit", blurb: "Red with cream trim." },
  { key: "fit_suit", icon: "👔", name: "Navy suit", cost: 280, kind: "fit", blurb: "For the big meetings." },
];

export function isShopItemKey(value: unknown): value is ShopItemKey {
  return typeof value === "string" && SHOP_ITEMS.some((item) => item.key === value);
}

export type Purchase = { item: ShopItemKey | OldStationKey; cost: number; at: Date };

/** Purchases from "mini.item_bought" events, oldest first. Bought again after the fresh start counts again. */
export function purchasesFromEvents(events: Array<{ meta: unknown; at: Date }>): Purchase[] {
  const out: Purchase[] = [];
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const meta = (event.meta ?? {}) as { item?: unknown; cost?: unknown };
    const item = meta.item;
    if (!isShopItemKey(item) && item !== "printer" && item !== "woodshop") continue;
    out.push({ item, cost: typeof meta.cost === "number" ? meta.cost : 0, at: event.at });
  }
  return out;
}

export type FocusView = {
  /** A focus timer is running, it's daytime and nothing watched is open. */
  building: boolean;
  /** A watched app is open while a focus timer runs. */
  distracted: boolean;
  /** A focus timer is running after his bedtime: it doesn't count. */
  tooLate: boolean;
  /** Epoch ms when the block under way began (the page ticks from it). */
  buildStartMs: number | null;
  /** The newest block lost in the timer that's running, if any. */
  lastDrop: Drop | null;
  timerLabel: string | null;
  owned: ShopItemKey[];
  parts: number;
  shop: Array<ShopItem & { owned: boolean; affordable: boolean }>;
};

export function deriveFocus(input: {
  now: Date;
  running: { label: string; category: string | null; start: Date } | null;
  clean: CleanTime;
  apps: AppStretch[];
  parts: number;
  owned: ShopItemKey[];
}): FocusView {
  const { now, clean } = input;
  const running = input.running && isFocusCategory(input.running.category) ? input.running : null;
  const openNow = input.apps.some((a) => a.start <= now && a.end >= now);
  const drops = running ? clean.drops.filter((d) => d.at >= running.start) : [];
  return {
    building: running !== null && clean.current !== null,
    distracted: running !== null && openNow,
    tooLate: running !== null && !openNow && isNight(now),
    buildStartMs: running && clean.current ? clean.current.getTime() : null,
    lastDrop: drops[drops.length - 1] ?? null,
    timerLabel: running?.label ?? null,
    owned: input.owned,
    parts: input.parts,
    shop: SHOP_ITEMS.map((item) => ({
      ...item,
      owned: input.owned.includes(item.key),
      affordable: input.parts >= item.cost,
    })),
  };
}

/** One count per task and one per habit per day, from do.completed / habit.logged events. */
export function doneMoments(
  tasks: Array<{ refId: string | null; at: Date }>,
  habits: Array<{ refId: string | null; at: Date }>,
  dayKey: (at: Date) => string,
): { tasks: Array<{ id: string | null; at: Date }>; habits: Date[] } {
  const firstBy = (rows: Array<{ refId: string | null; at: Date }>, key: (r: { refId: string | null; at: Date }) => string) => {
    const seen = new Map<string, { id: string | null; at: Date }>();
    for (const row of rows) {
      const k = key(row);
      const prev = seen.get(k);
      if (!prev || row.at < prev.at) seen.set(k, { id: row.refId, at: row.at });
    }
    return [...seen.values()];
  };
  return {
    tasks: firstBy(tasks, (r) => r.refId ?? `t${r.at.getTime()}`),
    habits: firstBy(habits, (r) => `${r.refId ?? "h"}|${dayKey(r.at)}`).map((r) => r.at),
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
