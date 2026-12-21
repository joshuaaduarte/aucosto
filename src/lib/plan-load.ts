// How heavy a planned day is, read off its blocks before the day starts.
//
// The rules come from how Josh's days actually go: more than ~8 blocks and
// the plan falls apart by noon, work blocks run over (~25%) so a block that
// starts the minute work ends is already late, and a day with no rest in it
// turns rest into "slacking" when it happens anyway. So the plan screen says
// three plain things, never a lecture: too many blocks, no breather after a
// work block, no rest planned. Planned rest that has ended counts as done.
// Pure: no DB, tested in tests/plan-load.test.ts.

export const PLAN_BLOCK_CAP = 8;
export const WORK_BUFFER_MINUTES = 15;

export type LoadBlock = { title: string; startsAt: Date; endsAt: Date };

const REST =
  /\b(rest|nap|walk|hike|soccer|sauna|shower|date|dinner with|movie|youtube|play|free time|chill|downtime|stretch|meditat|read(ing)?)\b/i;
const WORK =
  /\b(dash|work|lucid|skydio|focus|spec|deep|build|code|coding|meeting|huddle|email|emails|sheet|project|study)\b/i;

export function isRestBlock(title: string): boolean {
  return REST.test(title) && !WORK.test(title);
}

export function isWorkBlock(title: string): boolean {
  return WORK.test(title);
}

/** A rest block counts as done once its planned time has passed. */
export function restBlockCounts(block: { title: string; endsAt: Date }, now: Date): boolean {
  return isRestBlock(block.title) && block.endsAt.getTime() <= now.getTime();
}

export type PlanLoadNote = { key: "cap" | "buffer" | "rest"; line: string };

function clock(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function planLoadNotes(blocks: readonly LoadBlock[]): PlanLoadNote[] {
  const sorted = blocks
    .filter((b) => b.endsAt.getTime() > b.startsAt.getTime())
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (sorted.length === 0) return [];
  const notes: PlanLoadNote[] = [];

  if (sorted.length > PLAN_BLOCK_CAP) {
    const extra = sorted.length - PLAN_BLOCK_CAP;
    notes.push({
      key: "cap",
      line: `${sorted.length} blocks. Your cap is ${PLAN_BLOCK_CAP}, so merge ${extra === 1 ? "two small neighbours" : `${extra} small ones into their neighbours`}.`,
    });
  }

  const tight: { block: LoadBlock; next: LoadBlock }[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const block = sorted[i]!;
    const next = sorted[i + 1]!;
    if (!isWorkBlock(block.title)) continue;
    const gap = (next.startsAt.getTime() - block.endsAt.getTime()) / 60_000;
    if (gap < WORK_BUFFER_MINUTES) tight.push({ block, next });
  }
  if (tight.length > 0) {
    const first = tight[0]!;
    const more = tight.length > 1 ? ` (and ${tight.length - 1} more)` : "";
    notes.push({
      key: "buffer",
      line: `${first.block.title} ends at ${clock(first.block.endsAt)} and ${first.next.title} starts right after${more}. Work runs over, so leave ${WORK_BUFFER_MINUTES} minutes.`,
    });
  }

  if (sorted.length >= 3 && !sorted.some((b) => isRestBlock(b.title))) {
    notes.push({
      key: "rest",
      line: "No rest planned. Rest you plan is part of the day, not slacking, so add a walk or a break.",
    });
  }
  return notes;
}

// ── Workload: how full a day is ─────────────────────────────────────────────
//
// One plain line, Sunsama-style, so an over-full day shows before it starts:
// "6h 40m planned · 2h 10m open · 9 blocks (cap 8)". Open time is the waking
// day (5 AM, Josh is up by 4:30, to 9 PM, bed by 9) not covered by anything,
// mirrored meetings included; for today it counts from now.

/** Waking day the workload line measures, local hours. */
export const WORKLOAD_DAY_START_HOUR = 5;
export const WORKLOAD_DAY_END_HOUR = 21;

export type DayWorkload = {
  /** Minutes covered by something (own blocks and mirrored meetings). */
  plannedMinutes: number;
  /** Uncovered waking minutes left. */
  openMinutes: number;
  /** Own blocks on the day (mirrored calendars don't count toward the cap). */
  blockCount: number;
  overCap: boolean;
  /** Counted from now (today) rather than the whole day. */
  fromNow: boolean;
  line: string;
};

export function fmtMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * How full `day` is. `own` = the blocks you plan (they count toward the
 * cap); `fixed` = mirrored calendar events (they take time but aren't
 * yours to merge). Null when nothing is on the day.
 */
export function dayWorkload(input: {
  own: readonly LoadBlock[];
  fixed?: readonly LoadBlock[];
  day: Date;
  now: Date;
}): DayWorkload | null {
  const own = input.own.filter((b) => b.endsAt > b.startsAt);
  const fixed = (input.fixed ?? []).filter((b) => b.endsAt > b.startsAt);
  if (own.length === 0 && fixed.length === 0) return null;

  const dayStart = new Date(input.day);
  dayStart.setHours(WORKLOAD_DAY_START_HOUR, 0, 0, 0);
  const dayEnd = new Date(input.day);
  dayEnd.setHours(WORKLOAD_DAY_END_HOUR, 0, 0, 0);
  const all = [...own, ...fixed];
  const earliest = Math.min(dayStart.getTime(), ...all.map((b) => b.startsAt.getTime()));
  const latest = Math.max(dayEnd.getTime(), ...all.map((b) => b.endsAt.getTime()));
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const isToday = sameDay(input.day, input.now);
  // A past day's load is history, not a warning.
  if (!isToday && dayEnd.getTime() < input.now.getTime()) return null;
  // Today counts from now, rounded up to five minutes so the line reads calmly.
  const nowRounded = Math.ceil(input.now.getTime() / 300_000) * 300_000;
  const from = isToday ? Math.max(earliest, nowRounded) : earliest;
  const to = latest;
  const windowMinutes = Math.max(0, (to - from) / 60_000);

  // Union of covered spans inside the window.
  const spans = all
    .map((b) => [Math.max(from, b.startsAt.getTime()), Math.min(to, b.endsAt.getTime())] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of spans) {
    if (s > curEnd) {
      if (curEnd > curStart) covered += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else if (e > curEnd) {
      curEnd = e;
    }
  }
  if (curEnd > curStart) covered += curEnd - curStart;
  const plannedMinutes = Math.round(covered / 60_000);
  const openMinutes = Math.max(0, Math.round(windowMinutes - plannedMinutes));
  const blockCount = own.length;
  const overCap = blockCount > PLAN_BLOCK_CAP;

  if (isToday && windowMinutes === 0) return null;
  const parts = [
    `${fmtMinutes(plannedMinutes)} planned`,
    openMinutes > 0 ? `${fmtMinutes(openMinutes)} open` : "no open time",
  ];
  if (overCap) parts.push(`${blockCount} blocks (cap ${PLAN_BLOCK_CAP})`);
  const line = `${isToday ? "Rest of today: " : ""}${parts.join(" · ")}`;
  return { plannedMinutes, openMinutes, blockCount, overCap, fromNow: isToday, line };
}

/** Mirrored calendars: they take time but aren't blocks you planned. */
const MIRRORED = new Set(["feed", "phone"]);
/** Not blocks at all (sleep and wake sessions). */
const NOT_BLOCKS = new Set(["rhythm"]);

/**
 * Split a day's calendar items into your own blocks and mirrored events,
 * dropping all-day, cancelled and rhythm items, for `dayWorkload`.
 */
export function workloadInputs(
  items: ReadonlyArray<{
    title: string;
    startsAt: Date;
    endsAt: Date;
    allDay: boolean;
    status: string;
    sourceTool: string | null;
  }>,
  day: Date,
): { own: LoadBlock[]; fixed: LoadBlock[] } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const own: LoadBlock[] = [];
  const fixed: LoadBlock[] = [];
  for (const item of items) {
    if (item.allDay || item.status === "cancelled") continue;
    if (NOT_BLOCKS.has(item.sourceTool ?? "")) continue;
    if (item.startsAt >= end || item.endsAt <= start) continue;
    const block = { title: item.title, startsAt: item.startsAt, endsAt: item.endsAt };
    if (MIRRORED.has(item.sourceTool ?? "")) fixed.push(block);
    else own.push(block);
  }
  return { own, fixed };
}
