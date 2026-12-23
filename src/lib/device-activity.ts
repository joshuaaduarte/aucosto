// What the devices saw, beyond the watched phone apps: when the iPhone had
// any app in front (no names), and which app was in front on the Mac. The
// Mac job (scripts/mac-screen-time/) sends both; nothing here needs a tap.
//
// Two things come out of it:
// - a sleep estimate for nights Apple Health sent nothing: the long quiet
//   stretch overnight on both devices, always marked as an estimate;
// - "On the Mac" blocks: stretches of computer use that fill the hours at
//   home nothing else can see.
//
// Pure: no DB. Tested in tests/device-activity.test.ts.

export type Span = { start: number; end: number };

export type DeviceKind = "iphone" | "mac";

export type DeviceBatch = {
  device: DeviceKind;
  from: Date;
  through: Date;
  /** Mac only: which app was in front. */
  sessions: { app: string; start: Date; end: Date }[];
  /** iPhone only: any app in front, merged, no names. */
  active: { start: Date; end: Date }[];
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Sorted, overlapping or near (within `joinMs`) spans joined. */
export function mergeSpans(spans: Span[], joinMs = 0): Span[] {
  const sorted = spans.filter((span) => span.end > span.start).sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.start <= last.end + joinMs) last.end = Math.max(last.end, span.end);
    else out.push({ ...span });
  }
  return out;
}

export type DeviceActivity = {
  /** Any device in use (phone app in front, or a Mac app in front), merged. */
  active: Span[];
  mac: { app: string; start: number; end: number }[];
  /** Up to when each device has reported; null when it never has. */
  phoneThrough: number | null;
  macThrough: number | null;
};

/** Batches (any order, overlapping re-sends allowed) folded into one record. */
export function foldDeviceBatches(batches: DeviceBatch[]): DeviceActivity {
  const active: Span[] = [];
  const mac = new Map<string, { app: string; start: number; end: number }>();
  let phoneThrough: number | null = null;
  let macThrough: number | null = null;
  for (const batch of batches) {
    const through = batch.through.getTime();
    if (batch.device === "iphone") phoneThrough = Math.max(phoneThrough ?? 0, through);
    else macThrough = Math.max(macThrough ?? 0, through);
    for (const span of batch.active) active.push({ start: span.start.getTime(), end: span.end.getTime() });
    for (const session of batch.sessions) {
      const start = session.start.getTime();
      const end = session.end.getTime();
      if (!(end > start)) continue;
      const key = `${session.app}|${start}`;
      const prior = mac.get(key);
      if (!prior || prior.end < end) mac.set(key, { app: session.app, start, end });
      active.push({ start, end });
    }
  }
  return {
    active: mergeSpans(active),
    mac: [...mac.values()].sort((a, b) => a.start - b.start),
    phoneThrough,
    macThrough,
  };
}

// ── Sleep from the devices going quiet ──────────────────────────────────────

/** The night is looked for between 8 PM and noon. */
export const SLEEP_WINDOW_START_HOUR = 20;
/** A quiet stretch that ends before this hour is an evening off the phone, not a night. */
export const SLEEP_EARLIEST_END_HOUR = 3;
export const SLEEP_WINDOW_END_HOUR = 12;
/** A quiet stretch shorter than this is not sleep. */
export const SLEEP_MIN_GAP_MINUTES = 90;
/** Device use this short between two quiet stretches is a wake-up, not the end of the night. */
export const SLEEP_INTERRUPTION_MINUTES = 20;
/** Under this much, no estimate is offered. */
export const SLEEP_MIN_TOTAL_MINUTES = 180;

export type SleepEstimate = {
  /** Last device use before the night. */
  start: Date;
  /** First device use after it. */
  end: Date;
  /** Quiet minutes inside [start, end]: short wake-ups are taken out. */
  asleepMinutes: number;
  /** How many times a device was picked up in the night. */
  wakeUps: number;
};

/**
 * The night that ended on `morning` (any time on that local day), from device
 * use alone. Null when the devices haven't reported past the end of the
 * night yet (a quiet stretch still running may just be data not synced), or
 * when no stretch is long enough.
 *
 * It is a floor on time in bed without a device, not a sleep score: people
 * lie awake, and people touch their phone in the night.
 */
export function estimateSleep(input: { active: Span[]; coveredThrough: number | null; morning: Date }): SleepEstimate | null {
  const { morning } = input;
  if (input.coveredThrough === null) return null;
  const windowStart = new Date(morning.getFullYear(), morning.getMonth(), morning.getDate() - 1, SLEEP_WINDOW_START_HOUR).getTime();
  const windowEnd = Math.min(
    new Date(morning.getFullYear(), morning.getMonth(), morning.getDate(), SLEEP_WINDOW_END_HOUR).getTime(),
    input.coveredThrough,
  );
  if (windowEnd - windowStart < SLEEP_MIN_TOTAL_MINUTES * MINUTE) return null;
  const active = mergeSpans(input.active, MINUTE).filter((span) => span.end > windowStart - 6 * HOUR && span.start < windowEnd);

  // Quiet stretches inside the window, each bounded by use on both sides (the
  // window's own edges count as use: nothing before 8 PM is a night, and
  // noon ends any night).
  type Gap = Span & { openEnd: boolean };
  const gaps: Gap[] = [];
  let cursor = windowStart;
  for (const span of active) {
    if (span.end <= windowStart) continue;
    if (span.start > cursor) gaps.push({ start: cursor, end: Math.min(span.start, windowEnd), openEnd: false });
    cursor = Math.max(cursor, span.end);
    if (cursor >= windowEnd) break;
  }
  // The stretch running up to the edge of what the devices have reported is
  // only a night once the report reaches noon.
  const reachedNoon = windowEnd >= new Date(morning.getFullYear(), morning.getMonth(), morning.getDate(), SLEEP_WINDOW_END_HOUR).getTime();
  if (cursor < windowEnd && reachedNoon) gaps.push({ start: cursor, end: windowEnd, openEnd: true });

  const long = gaps.filter((gap) => gap.end - gap.start >= SLEEP_MIN_GAP_MINUTES * MINUTE);
  if (long.length === 0) return null;
  // Join stretches split by a short pick-up.
  const nights: Array<{ start: number; end: number; asleep: number; wakeUps: number }> = [];
  for (const gap of long) {
    const last = nights[nights.length - 1];
    if (last && gap.start - last.end <= SLEEP_INTERRUPTION_MINUTES * MINUTE) {
      last.end = gap.end;
      last.asleep += gap.end - gap.start;
      last.wakeUps += 1;
    } else {
      nights.push({ start: gap.start, end: gap.end, asleep: gap.end - gap.start, wakeUps: 0 });
    }
  }
  const earliestEnd = new Date(morning.getFullYear(), morning.getMonth(), morning.getDate(), SLEEP_EARLIEST_END_HOUR).getTime();
  const best = nights.filter((night) => night.end >= earliestEnd).sort((a, b) => b.asleep - a.asleep)[0];
  if (!best) return null;
  const asleepMinutes = Math.round(best.asleep / MINUTE);
  if (asleepMinutes < SLEEP_MIN_TOTAL_MINUTES) return null;
  return { start: new Date(best.start), end: new Date(best.end), asleepMinutes, wakeUps: best.wakeUps };
}

/** Longer than this is a phone left alone for a morning, not a night worth showing as sleep. */
const SLEEP_BELIEVABLE_MINUTES = 12 * 60;

/** The estimate when it can pass for a night's sleep in Health's numbers, else null. */
export function believableNight(estimate: SleepEstimate | null): SleepEstimate | null {
  return estimate && estimate.asleepMinutes <= SLEEP_BELIEVABLE_MINUTES ? estimate : null;
}

// ── On the Mac ──────────────────────────────────────────────────────────────

/** Mac use this close together is one sitting. */
export const MAC_BLOCK_JOIN_MINUTES = 10;
/** A sitting shorter than this isn't worth a row. */
export const MAC_BLOCK_MIN_MINUTES = 15;

export type MacBlock = {
  start: Date;
  end: Date;
  /** Minutes with an app in front (breaks inside the sitting left out). */
  minutes: number;
  /** Apps by minutes, most first. */
  apps: { app: string; minutes: number }[];
};

/** Sittings at the Mac overlapping [from, to), clipped to it. */
export function macBlocks(sessions: DeviceActivity["mac"], from: Date, to: Date): MacBlock[] {
  const lo = from.getTime();
  const hi = to.getTime();
  const clipped = sessions
    .map((session) => ({ app: session.app, start: Math.max(session.start, lo), end: Math.min(session.end, hi) }))
    .filter((session) => session.end > session.start)
    .sort((a, b) => a.start - b.start);
  const blocks: Array<{ start: number; end: number; byApp: Map<string, number> }> = [];
  for (const session of clipped) {
    let block = blocks[blocks.length - 1];
    if (!block || session.start - block.end > MAC_BLOCK_JOIN_MINUTES * MINUTE) {
      block = { start: session.start, end: session.end, byApp: new Map() };
      blocks.push(block);
    }
    block.end = Math.max(block.end, session.end);
    block.byApp.set(session.app, (block.byApp.get(session.app) ?? 0) + (session.end - session.start));
  }
  return blocks
    .map((block) => {
      const apps = [...block.byApp.entries()]
        .map(([app, ms]) => ({ app, minutes: Math.round(ms / MINUTE) }))
        .filter((item) => item.minutes > 0)
        .sort((a, b) => b.minutes - a.minutes);
      return {
        start: new Date(block.start),
        end: new Date(block.end),
        minutes: apps.reduce((sum, item) => sum + item.minutes, 0),
        apps,
      };
    })
    .filter((block) => block.minutes >= MAC_BLOCK_MIN_MINUTES);
}

/**
 * "Claude, Chrome": a sitting's top apps by name. The day strip uses this
 * because a row can be only the part of a sitting that isn't tracked yet, so
 * the sitting's own minutes would overstate the row.
 */
export function macAppNames(block: Pick<MacBlock, "apps">, max = 3): string {
  return block.apps
    .slice(0, max)
    .map((item) => item.app)
    .join(", ");
}

/** "Claude 1h 40m, Chrome 30m" for a sitting's top apps. */
export function macAppsLine(block: Pick<MacBlock, "apps">, max = 3): string {
  const words = (minutes: number) =>
    minutes < 60 ? `${minutes}m` : minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
  return block.apps
    .slice(0, max)
    .map((item) => `${item.app} ${words(item.minutes)}`)
    .join(", ");
}
