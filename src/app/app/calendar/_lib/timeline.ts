// Pure derive logic for the planned-vs-actual day timeline.
// Positions calendar items (planned lane) and time entries (actual lane)
// as percentage offsets inside a shared hour window. Tested in
// tests/calendar-timeline.test.ts.

import type { CalendarItem, TimeEntry } from "@/generated/prisma/client";
import { categoryColor } from "@/lib/time-categories";

export type TimelineBlock = {
  id: string;
  title: string;
  detail: string;
  color: string;
  topPct: number;
  heightPct: number;
  /** Horizontal slot within the lane — overlapping blocks split into
      side-by-side sub-columns (Google Calendar style). Full-width blocks
      get leftPct 0 / widthPct 100. */
  leftPct: number;
  widthPct: number;
  running: boolean;
  muted: boolean;
  /** Extra line for the hover card and tooltip (e.g. "started 8 min late"). */
  note?: string | null;
};

export type TimelineHourMark = {
  hour: number;
  label: string;
  topPct: number;
};

export type DayTimelineModel = {
  windowStart: Date;
  windowEnd: Date;
  hourMarks: TimelineHourMark[];
  planned: TimelineBlock[];
  actual: TimelineBlock[];
  /** Read-only sleep context behind the tracked lane (only sleep that falls
      inside the visible window — the night itself is folded into `sleep`). */
  context: TimelineBlock[];
  /** All-day items (birthdays, feed events) for the row above the grid. */
  allDay: { id: string; title: string; color: string }[];
  /** "Up 4:45 AM" marker — the wake time, never a running block. */
  wake: { topPct: number | null; label: string } | null;
  /** Last night folded into one line: "Slept 9:10 PM–4:45 AM · 7h 35m". */
  sleep: { label: string } | null;
  /** Past time since waking with nothing tracked ("Not tracked"). */
  untracked: { topPct: number; heightPct: number; minutes: number; label: string }[];
  summary: {
    plannedCount: number;
    doneCount: number;
    trackedMinutes: number;
    untrackedMinutes: number;
    /** Phone app minutes on this day, and the part inside tracked time. */
    phoneMinutes: number;
    phoneDuringTrackedMinutes: number;
  };
  /** Habit reminder templates as ghost blocks behind the planned lane. */
  habits: HabitGhostBlock[];
  /** Phone app bursts (Instagram, YouTube…) drawn over the tracked lane:
      time on the phone isn't time spent on the block it lands in. */
  phone: PhoneBurst[];
  nowPct: number | null;
};

/** One phone app session (from src/lib/app-usage.ts appUseSessions). */
export type PhoneSessionInput = {
  app: string;
  start: Date;
  end: Date;
  /** No real close arrived: the end is a guess (capped or next app). */
  inferredEnd?: boolean;
};

export type PhoneBurst = {
  id: string;
  topPct: number;
  heightPct: number;
  minutes: number;
  /** "Instagram 14m · YouTube 3m" */
  apps: string;
  /** "9:12–9:31 AM" */
  label: string;
  /** Title of the tracked block it landed in, if any. */
  during: string | null;
  /** Some of it has no close signal, so its end is a guess. */
  guessed: boolean;
};

/** Sessions closer than this join one burst. */
export const PHONE_BURST_JOIN_MINUTES = 5;

/**
 * A recurring habit projected onto a single day. `reminderMinutes` is minutes
 * since local midnight (the server runtime is TZ-pinned, so this maps to a
 * wall-clock time); `durationMinutes` defaults are resolved by the caller.
 */
export type HabitGhostInput = {
  id: string;
  title: string;
  /** Category/colour key (the habit's bucket, falling back to "habit"). */
  category: string;
  reminderMinutes: number;
  durationMinutes: number;
  /** Optional flexible window (minutes since midnight). Both set ⇒ draw a band. */
  windowStartMinutes?: number | null;
  windowEndMinutes?: number | null;
};

/**
 * A positioned habit ghost block. Carries the absolute ISO window for that day
 * so the action popover can start a timer or log a past entry without
 * recomputing wall-clock math on the client.
 */
export type HabitGhostBlock = {
  id: string;
  habitId: string;
  title: string;
  category: string;
  color: string;
  timeLabel: string;
  startIso: string;
  endIso: string;
  topPct: number;
  heightPct: number;
  leftPct: number;
  widthPct: number;
  /**
   * The flexible window drawn as a translucent band behind the ghost. Shares
   * the ghost's horizontal column (leftPct/widthPct). `matched` ⇒ a real
   * tracked entry overlapped the window that day (the "ideal week" hit mark).
   */
  band: {
    topPct: number;
    heightPct: number;
    matched: boolean;
  } | null;
};

/** Soft, read-only context colors for rhythm sessions on the timeline. */
const RHYTHM_CONTEXT_COLOR = {
  sleep: "#94a3b8", // slate — a light gray block
} as const;

const MIN_START_HOUR = 7;
const MIN_END_HOUR = 22;

/**
 * Blocks occupy at least this many minutes of vertical space so short
 * entries stay readable and tappable (~16px at the component's 44px/hour
 * scale). The inflation happens in the TIME domain, before overlap
 * detection — so back-to-back short entries that would visually collide
 * are treated as overlapping and split into sub-columns instead of
 * painting over each other.
 */
const MIN_BLOCK_MINUTES = 22;

type LaneInterval<T> = {
  data: T;
  startMs: number;
  endMs: number;
};

type LanePlacement<T> = {
  data: T;
  topPct: number;
  heightPct: number;
  leftPct: number;
  widthPct: number;
};

/**
 * Assign vertical positions plus side-by-side sub-columns for a lane.
 * Greedy interval-graph coloring: blocks are clustered while their
 * (min-height-inflated) spans chain-overlap; within a cluster each block
 * takes the first free column, and every block in the cluster shares the
 * cluster's column count for its width.
 */
function layoutLane<T>(
  intervals: LaneInterval<T>[],
  windowStartMs: number,
  windowMs: number,
): LanePlacement<T>[] {
  const minMs = MIN_BLOCK_MINUTES * 60_000;
  const sorted = [...intervals].sort(
    (a, b) => a.startMs - b.startMs || a.endMs - b.endMs,
  );

  type Working = {
    interval: LaneInterval<T>;
    effEndMs: number;
    col: number;
    cols: number;
  };
  const placed: Working[] = [];
  let cluster: Working[] = [];
  let columnEnds: number[] = [];

  const closeCluster = () => {
    const cols = Math.max(1, columnEnds.length);
    for (const block of cluster) block.cols = cols;
    cluster = [];
    columnEnds = [];
  };

  for (const interval of sorted) {
    const effEndMs = Math.max(interval.endMs, interval.startMs + minMs);
    if (
      columnEnds.length > 0 &&
      columnEnds.every((end) => end <= interval.startMs)
    ) {
      closeCluster();
    }
    let col = columnEnds.findIndex((end) => end <= interval.startMs);
    if (col === -1) {
      col = columnEnds.length;
      columnEnds.push(effEndMs);
    } else {
      columnEnds[col] = effEndMs;
    }
    const block: Working = { interval, effEndMs, col, cols: 1 };
    placed.push(block);
    cluster.push(block);
  }
  closeCluster();

  return placed.map((block) => {
    const topPct = clampPct(
      ((block.interval.startMs - windowStartMs) / windowMs) * 100,
    );
    const bottomPct = clampPct(
      ((Math.min(block.effEndMs, windowStartMs + windowMs) - windowStartMs) /
        windowMs) *
        100,
    );
    const widthPct = 100 / block.cols;
    return {
      data: block.interval.data,
      topPct,
      heightPct: Math.max(bottomPct - topPct, 1.5),
      leftPct: block.col * widthPct,
      widthPct,
    };
  });
}

type PlannedInput = Pick<
  CalendarItem,
  "id" | "title" | "startsAt" | "endsAt" | "allDay" | "status" | "kind"
> & {
  sourceTool?: string | null;
  categoryId?: string | null;
  /** "Planned 9:00–10:00 AM" when the block moved after its plan locked. */
  plannedNote?: string | null;
  /**
   * Derived from linked time (src/lib/block-work.ts): "worked" reads like
   * done, "in_progress" while a linked timer runs. Never stored.
   */
  workState?: "worked" | "in_progress" | null;
  /** "42m of 1h", shown after the time range. */
  workLabel?: string | null;
  /** "started 8 min late", hover card / tooltip only. */
  workNote?: string | null;
};

type ActualInput = Pick<
  TimeEntry,
  "id" | "label" | "category" | "startedAt" | "endedAt"
>;

type RhythmInput = {
  id: string;
  type: string;
  startedAt: Date;
  endedAt: Date | null;
  /** "HH:mm" the person said they woke (wakeup sessions only). */
  wakeTime?: string | null;
};

/** A sleep session still open after this long is stuck, not "in bed now". */
const STUCK_SLEEP_MS = 18 * 3_600_000;
/** Gaps shorter than this between tracked entries aren't worth flagging. */
const MIN_UNTRACKED_MINUTES = 20;

function dayBounds(day: Date): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

/**
 * When the person got up on `day`: the wake time they logged (a wakeup
 * session's "HH:mm", placed on that day), else the end of a sleep session that
 * finished that morning. A wakeup session's own startedAt is only a fallback —
 * it records when the wake time was *logged*, which can be late at night.
 */
export function wakeAtForDay(
  rhythms: RhythmInput[],
  day: Date,
): Date | null {
  const { start, end } = dayBounds(day);
  for (const rhythm of rhythms) {
    if (rhythm.type !== "wakeup") continue;
    if (rhythm.startedAt < start || rhythm.startedAt >= end) continue;
    const match = rhythm.wakeTime?.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      const at = new Date(start);
      at.setHours(Number(match[1]), Number(match[2]), 0, 0);
      return at;
    }
  }
  const sleep = lastNightSleep(rhythms, day);
  if (sleep?.endedAt) return sleep.endedAt;
  return null;
}

/** The sleep session that ended on the morning of `day` (before noon). */
export function lastNightSleep(
  rhythms: RhythmInput[],
  day: Date,
): RhythmInput | null {
  const { start } = dayBounds(day);
  const noon = new Date(start.getTime() + 12 * 3_600_000);
  let best: RhythmInput | null = null;
  for (const rhythm of rhythms) {
    if (rhythm.type !== "sleep" || !rhythm.endedAt) continue;
    if (rhythm.endedAt < start || rhythm.endedAt > noon) continue;
    if (!best || rhythm.endedAt > best.endedAt!) best = rhythm;
  }
  return best;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Merge [start,end] intervals (ms) into a sorted, non-overlapping list. */
function mergeIntervals(intervals: [number, number][]): [number, number][] {
  const sorted = intervals
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function formatShort(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Total overlap between two sets of [start, end) intervals (each merged). */
function overlapMs(a: [number, number][], b: [number, number][]): number {
  let total = 0;
  for (const [a0, a1] of a) {
    for (const [b0, b1] of b) {
      const ms = Math.min(a1, b1) - Math.max(a0, b0);
      if (ms > 0) total += ms;
    }
  }
  return total;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function clampPct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export type DayTimelineInput = {
  items: PlannedInput[];
  entries: ActualInput[];
  rhythms?: RhythmInput[];
  /** Habit reminder templates due on this day (caller filters by weekday). */
  habits?: HabitGhostInput[];
  /** TimeCategory id → color, so a categorized planned block tints to match. */
  categoryColors?: Record<string, string>;
  /** Phone app sessions (any range; clipped to the day here). */
  phone?: PhoneSessionInput[];
  day: Date;
  now: Date;
};

/**
 * Compute the visible hour window [startHour, endHour] for a single day,
 * expanding the default 07:00–22:00 to fit any item/entry/rhythm that spills
 * outside it. Exported so multi-day views can union the windows across their
 * columns and render every day against one shared y-axis.
 */
export function dayWindowHours(input: DayTimelineInput): {
  startHour: number;
  endHour: number;
} {
  const dayStart = new Date(input.day);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  // Expand the visible window to fit everything, default 07:00–22:00.
  let startHour = MIN_START_HOUR;
  let endHour = MIN_END_HOUR;
  const consider = (start: Date, end: Date) => {
    const from = Math.max(start.getTime(), dayStart.getTime());
    const to = Math.min(end.getTime(), dayEnd.getTime());
    if (to <= from) return;
    startHour = Math.min(
      startHour,
      Math.floor((from - dayStart.getTime()) / 3_600_000),
    );
    endHour = Math.max(
      endHour,
      Math.ceil((to - dayStart.getTime()) / 3_600_000),
    );
  };
  for (const item of input.items) {
    if (item.allDay) continue;
    consider(item.startsAt, item.endsAt);
  }
  for (const entry of input.entries) {
    consider(entry.startedAt, entry.endedAt ?? input.now);
  }
  // The night is folded into one line above the grid, so sleep never stretches
  // the axis; only the wake time pulls the start earlier ("Up 4:45").
  const wakeAt = wakeAtForDay(input.rhythms ?? [], input.day);
  if (wakeAt) consider(wakeAt, new Date(wakeAt.getTime() + 60_000));
  startHour = Math.max(0, startHour);
  endHour = Math.min(24, Math.max(endHour, startHour + 1));
  return { startHour, endHour };
}

export function buildDayTimeline(
  input: DayTimelineInput & {
    /** Force the hour window (e.g. a shared y-axis across multi-day columns). */
    bounds?: { startHour: number; endHour: number };
  },
): DayTimelineModel {
  const dayStart = new Date(input.day);
  dayStart.setHours(0, 0, 0, 0);

  const timed = input.items.filter((item) => !item.allDay);
  const rhythms = input.rhythms ?? [];

  const { startHour, endHour } = input.bounds ?? dayWindowHours(input);

  // dayStart is the single wall-clock anchor (local midnight). Derive the
  // window bounds AND the hour marks as plain epoch offsets from it so block
  // positions (also epoch-based) line up exactly with the axis. Mixing a
  // wall-clock setHours() for the start with epoch math for the end/marks
  // drifts them apart by an hour across a DST boundary.
  const windowStart = new Date(dayStart.getTime() + startHour * 3_600_000);
  const windowEnd = new Date(dayStart.getTime() + endHour * 3_600_000);
  const windowMs = windowEnd.getTime() - windowStart.getTime();

  const windowStartMs = windowStart.getTime();
  const clip = (start: Date, end: Date) => ({
    startMs: Math.max(start.getTime(), windowStartMs),
    endMs: Math.min(end.getTime(), windowEnd.getTime()),
  });

  const planned: TimelineBlock[] = layoutLane(
    timed
      .filter((item) => item.endsAt > windowStart && item.startsAt < windowEnd)
      .map((item) => ({ data: item, ...clip(item.startsAt, item.endsAt) })),
    windowStartMs,
    windowMs,
  ).map(({ data: item, ...placement }) => ({
    id: item.id,
    title: item.title,
    detail: [
      `${formatShort(item.startsAt)}–${formatShort(item.endsAt)}`,
      item.workLabel ?? null,
      item.plannedNote ?? null,
    ]
      .filter(Boolean)
      .join(" · "),
    note: item.workNote ?? null,
    // An explicit category wins: tint the block to its TimeCategory color.
    // Otherwise fall back to the source-tool color language used app-wide:
    // task-sourced blocks "do", habit blocks "habit", native blocks "calendar".
    color:
      (item.categoryId && input.categoryColors?.[item.categoryId]) ||
      (item.kind === "external"
        ? categoryColor(null)
        : item.sourceTool === "do"
          ? categoryColor("do")
          : item.sourceTool === "habit"
            ? categoryColor("habit")
            : categoryColor("calendar")),
    ...placement,
    running: item.workState === "in_progress",
    muted: item.status === "done" || item.workState === "worked",
  }));

  const actual: TimelineBlock[] = layoutLane(
    input.entries
      .filter((entry) => {
        const end = entry.endedAt ?? input.now;
        return end > windowStart && entry.startedAt < windowEnd;
      })
      .map((entry) => ({
        data: entry,
        ...clip(entry.startedAt, entry.endedAt ?? input.now),
      })),
    windowStartMs,
    windowMs,
  ).map(({ data: entry, ...placement }) => ({
    id: entry.id,
    title: entry.label,
    detail: entry.endedAt
      ? `${formatShort(entry.startedAt)}–${formatShort(entry.endedAt)}`
      : `${formatShort(entry.startedAt)} – now`,
    color: categoryColor(entry.category),
    ...placement,
    running: !entry.endedAt,
    muted: false,
  }));

  // Sleep context: only sleep that falls inside the visible window (an early
  // night, a nap) draws as a soft band. Wakeup ("Morning") sessions never draw
  // as blocks: they record when a wake time was logged, not a span of time, so
  // drawing them "running until now" painted a bogus all-day Morning block.
  const night = lastNightSleep(rhythms, input.day);
  const context: TimelineBlock[] = layoutLane(
    rhythms
      .filter((rhythm) => rhythm.type === "sleep" && rhythm.id !== night?.id)
      .filter(
        (rhythm) =>
          rhythm.endedAt !== null ||
          input.now.getTime() - rhythm.startedAt.getTime() < STUCK_SLEEP_MS,
      )
      .filter((rhythm) => {
        const end = rhythm.endedAt ?? input.now;
        return end > windowStart && rhythm.startedAt < windowEnd;
      })
      .map((rhythm) => ({
        data: rhythm,
        ...clip(rhythm.startedAt, rhythm.endedAt ?? input.now),
      })),
    windowStartMs,
    windowMs,
  ).map(({ data: rhythm, ...placement }) => ({
    id: `rhythm-${rhythm.id}`,
    title: "Sleep",
    detail: `${formatShort(rhythm.startedAt)}–${formatShort(rhythm.endedAt ?? input.now)}`,
    color: RHYTHM_CONTEXT_COLOR.sleep,
    // Context spans the full lane width — it's a backdrop, not a column.
    topPct: placement.topPct,
    heightPct: placement.heightPct,
    leftPct: 0,
    widthPct: 100,
    running: rhythm.endedAt === null,
    muted: true,
  }));

  // Wake marker + last night, folded into one line.
  const wakeAt = wakeAtForDay(rhythms, input.day);
  const wake = wakeAt
    ? {
        topPct:
          wakeAt >= windowStart && wakeAt <= windowEnd
            ? clampPct(((wakeAt.getTime() - windowStartMs) / windowMs) * 100)
            : null,
        label: `Up ${formatShort(wakeAt)}`,
      }
    : null;
  const sleep =
    night && night.endedAt
      ? {
          label: `Slept ${formatShort(night.startedAt)}–${formatShort(night.endedAt)} · ${formatDuration(
            (night.endedAt.getTime() - night.startedAt.getTime()) / 60_000,
          )}`,
        }
      : null;

  // All-day row: items that cover this day without a time.
  const dayEndMs = dayStart.getTime() + 24 * 3_600_000;
  const allDay = input.items
    .filter(
      (item) =>
        item.allDay &&
        item.startsAt.getTime() < dayEndMs &&
        item.endsAt.getTime() > dayStart.getTime(),
    )
    .map((item) => ({
      id: item.id,
      title: item.title,
      color:
        (item.categoryId && input.categoryColors?.[item.categoryId]) ||
        categoryColor(item.kind === "external" ? null : "calendar"),
    }));

  // Tracked minutes on this day + past waking time with nothing tracked.
  const dayEntryIntervals = mergeIntervals(
    input.entries.map((entry) => [
      Math.max(entry.startedAt.getTime(), dayStart.getTime()),
      Math.min((entry.endedAt ?? input.now).getTime(), dayEndMs),
    ]),
  );
  const trackedMinutes = Math.round(
    dayEntryIntervals.reduce((sum, [a, b]) => sum + (b - a), 0) / 60_000,
  );
  const timedToday = timed.filter(
    (item) =>
      item.startsAt.getTime() < dayEndMs &&
      item.endsAt.getTime() > dayStart.getTime(),
  );
  const activityStarts = [
    ...timedToday.map((item) => item.startsAt.getTime()),
    ...dayEntryIntervals.map(([a]) => a),
  ];
  const activityEnds = [
    ...timedToday.map((item) => item.endsAt.getTime()),
    ...dayEntryIntervals.map(([, b]) => b),
  ];
  const untracked: DayTimelineModel["untracked"] = [];
  const fromMs = Math.max(
    dayStart.getTime(),
    wakeAt?.getTime() ??
      (activityStarts.length ? Math.min(...activityStarts) : dayEndMs),
  );
  const toMs = Math.min(
    input.now.getTime(),
    dayEndMs,
    activityEnds.length ? Math.max(...activityEnds) : fromMs,
  );
  if (toMs > fromMs) {
    let cursor = fromMs;
    const gaps: [number, number][] = [];
    for (const [a, b] of dayEntryIntervals) {
      if (b <= cursor) continue;
      if (a > cursor) gaps.push([cursor, Math.min(a, toMs)]);
      cursor = Math.max(cursor, b);
      if (cursor >= toMs) break;
    }
    if (cursor < toMs) gaps.push([cursor, toMs]);
    for (const [a, b] of gaps) {
      const minutes = Math.round((b - a) / 60_000);
      if (minutes < MIN_UNTRACKED_MINUTES) continue;
      const startMs = Math.max(a, windowStartMs);
      const endMs = Math.min(b, windowEnd.getTime());
      if (endMs <= startMs) continue;
      const topPct = clampPct(((startMs - windowStartMs) / windowMs) * 100);
      const bottomPct = clampPct(((endMs - windowStartMs) / windowMs) * 100);
      untracked.push({
        topPct,
        heightPct: bottomPct - topPct,
        minutes,
        label: `${formatShort(new Date(a))}–${formatShort(new Date(b))}`,
      });
    }
  }
  const untrackedMinutes = untracked.reduce((sum, gap) => sum + gap.minutes, 0);

  // Phone bursts: sessions clipped to the day, joined when close together.
  const phoneOnDay = (input.phone ?? [])
    .map((session) => ({
      ...session,
      startMs: Math.max(session.start.getTime(), dayStart.getTime()),
      endMs: Math.min(session.end.getTime(), dayEndMs),
    }))
    .filter((session) => session.endMs > session.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  const phoneIntervals = mergeIntervals(
    phoneOnDay.map((session) => [session.startMs, session.endMs]),
  );
  const phoneMinutes = Math.round(
    phoneIntervals.reduce((sum, [a, b]) => sum + (b - a), 0) / 60_000,
  );
  const phoneDuringTrackedMinutes = Math.round(
    overlapMs(phoneIntervals, dayEntryIntervals) / 60_000,
  );
  const phone: PhoneBurst[] = [];
  const joinMs = PHONE_BURST_JOIN_MINUTES * 60_000;
  let group: typeof phoneOnDay = [];
  const flushBurst = () => {
    if (group.length === 0) return;
    const startMs = group[0]!.startMs;
    const endMs = Math.max(...group.map((session) => session.endMs));
    const minutes = Math.round(
      mergeIntervals(group.map((s) => [s.startMs, s.endMs])).reduce(
        (sum, [a, b]) => sum + (b - a),
        0,
      ) / 60_000,
    );
    const byApp = new Map<string, { app: string; ms: number }>();
    for (const session of group) {
      const key = session.app.toLowerCase();
      const row = byApp.get(key) ?? { app: session.app, ms: 0 };
      row.ms += session.endMs - session.startMs;
      byApp.set(key, row);
    }
    const apps = [...byApp.values()]
      .sort((a, b) => b.ms - a.ms)
      .map((row) => `${row.app} ${formatMinutes(Math.max(1, Math.round(row.ms / 60_000)))}`)
      .join(" · ");
    const clipStart = Math.max(startMs, windowStartMs);
    const clipEnd = Math.min(endMs, windowEnd.getTime());
    if (minutes >= 1 && clipEnd > clipStart) {
      let during: string | null = null;
      let best = 0;
      for (const entry of input.entries) {
        const ms =
          Math.min((entry.endedAt ?? input.now).getTime(), endMs) -
          Math.max(entry.startedAt.getTime(), startMs);
        if (ms > best) {
          best = ms;
          during = entry.label;
        }
      }
      const topPct = clampPct(((clipStart - windowStartMs) / windowMs) * 100);
      const bottomPct = clampPct(((clipEnd - windowStartMs) / windowMs) * 100);
      phone.push({
        id: `phone-${startMs}`,
        topPct,
        heightPct: bottomPct - topPct,
        minutes,
        apps,
        label: `${formatShort(new Date(startMs))}–${formatShort(new Date(endMs))}`,
        during,
        guessed: group.some((session) => session.inferredEnd),
      });
    }
    group = [];
  };
  for (const session of phoneOnDay) {
    const lastEnd = group.length
      ? Math.max(...group.map((s) => s.endMs))
      : null;
    if (lastEnd != null && session.startMs - lastEnd > joinMs) flushBurst();
    group.push(session);
  }
  flushBurst();

  // Each tracked block says how much of it went to the phone.
  if (phoneOnDay.length > 0) {
    for (const block of actual) {
      const entry = input.entries.find((e) => e.id === block.id);
      if (!entry) continue;
      const entryInterval: [number, number][] = [
        [entry.startedAt.getTime(), (entry.endedAt ?? input.now).getTime()],
      ];
      const byApp = new Map<string, { app: string; ms: number }>();
      for (const session of phoneOnDay) {
        const ms = overlapMs([[session.startMs, session.endMs]], entryInterval);
        if (ms <= 0) continue;
        const key = session.app.toLowerCase();
        const row = byApp.get(key) ?? { app: session.app, ms: 0 };
        row.ms += ms;
        byApp.set(key, row);
      }
      const total = overlapMs(phoneIntervals, entryInterval);
      const minutes = Math.round(total / 60_000);
      if (minutes < 1) continue;
      const top = [...byApp.values()].sort((a, b) => b.ms - a.ms)[0]!;
      const where = byApp.size > 1 ? "on your phone" : `on ${top.app}`;
      block.note = `${formatMinutes(minutes)} of this ${where}`;
    }
  }

  const summary = {
    plannedCount: timedToday.length,
    doneCount: timedToday.filter(
      (item) => item.status === "done" || item.workState === "worked",
    ).length,
    trackedMinutes,
    untrackedMinutes,
    phoneMinutes,
    phoneDuringTrackedMinutes,
  };

  // Habit ghosts: project each due habit's reminder window onto this day and
  // lay them out (side-by-side if they overlap) within the same window. They
  // don't expand the axis — they're templates, clipped to whatever the real
  // items/entries already opened up.
  const habitGhosts = input.habits ?? [];
  const habits: HabitGhostBlock[] = layoutLane(
    habitGhosts
      .map((habit) => {
        const startMs = dayStart.getTime() + habit.reminderMinutes * 60_000;
        const endMs = startMs + Math.max(1, habit.durationMinutes) * 60_000;
        return { data: { habit, startMs, endMs }, startMs, endMs };
      })
      .filter(
        ({ startMs, endMs }) =>
          endMs > windowStartMs && startMs < windowEnd.getTime(),
      ),
    windowStartMs,
    windowMs,
  ).map(({ data, ...placement }) => {
    const { habit, startMs, endMs } = data;
    const start = new Date(startMs);
    const end = new Date(endMs);

    // Flexible window band: position the full window (clipped to the visible
    // axis) and flag it matched when any tracked entry overlapped it that day.
    let band: HabitGhostBlock["band"] = null;
    if (
      habit.windowStartMinutes != null &&
      habit.windowEndMinutes != null &&
      habit.windowEndMinutes > habit.windowStartMinutes
    ) {
      const bandStartMs = dayStart.getTime() + habit.windowStartMinutes * 60_000;
      const bandEndMs = dayStart.getTime() + habit.windowEndMinutes * 60_000;
      if (bandEndMs > windowStartMs && bandStartMs < windowEnd.getTime()) {
        const topPct = clampPct(((bandStartMs - windowStartMs) / windowMs) * 100);
        const bottomPct = clampPct(
          ((Math.min(bandEndMs, windowEnd.getTime()) - windowStartMs) / windowMs) *
            100,
        );
        const matched = input.entries.some((entry) => {
          const eStart = entry.startedAt.getTime();
          const eEnd = (entry.endedAt ?? input.now).getTime();
          return eStart < bandEndMs && eEnd > bandStartMs;
        });
        band = {
          topPct,
          heightPct: Math.max(bottomPct - topPct, 1.5),
          matched,
        };
      }
    }

    return {
      id: `habit-${habit.id}`,
      habitId: habit.id,
      title: habit.title,
      category: habit.category,
      color: categoryColor(habit.category),
      timeLabel: `${formatShort(start)}–${formatShort(end)}`,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      ...placement,
      band,
    };
  });

  const hourCount = endHour - startHour;
  const step = hourCount > 12 ? 2 : 1;
  const hourMarks: TimelineHourMark[] = [];
  for (let hour = startHour; hour <= endHour; hour += step) {
    const at = new Date(dayStart.getTime() + hour * 3_600_000);
    hourMarks.push({
      hour,
      label: at.toLocaleTimeString([], { hour: "numeric" }),
      topPct: clampPct(((hour - startHour) / hourCount) * 100),
    });
  }

  const nowPct =
    input.now >= windowStart && input.now <= windowEnd
      ? clampPct(
          ((input.now.getTime() - windowStart.getTime()) / windowMs) * 100,
        )
      : null;

  return {
    windowStart,
    windowEnd,
    hourMarks,
    planned,
    actual,
    context,
    allDay,
    wake,
    sleep,
    untracked,
    summary,
    habits,
    phone,
    nowPct,
  };
}

/**
 * Phone view, plan drawn over what happened: tracked blocks whose own label
 * should stay off. A plan block over most of it with the same name already
 * says it (its check says it was done), and a plan title landing on the
 * label's line would print two names on top of each other. The colour, the
 * tap and the details stay either way.
 */
export function hiddenActualLabels(
  planned: TimelineBlock[],
  actual: TimelineBlock[],
  heightPx: number,
): Set<string> {
  const LINE_PX = 30;
  const px = (pct: number) => (pct / 100) * heightPx;
  const name = (title: string) => title.trim().toLowerCase();
  const hidden = new Set<string>();
  for (const block of actual) {
    const top = px(block.topPct);
    const bottom = top + px(block.heightPct);
    for (const plan of planned) {
      const planTop = px(plan.topPct);
      const planBottom = planTop + px(plan.heightPct);
      const shared = Math.min(bottom, planBottom) - Math.max(top, planTop);
      if (shared <= 0) continue;
      const sameName = name(plan.title) === name(block.title) && shared >= (bottom - top) / 2;
      // The plan's title sits at its top, the tracked label at its bottom.
      const collides = planTop < bottom && planTop + LINE_PX > bottom - LINE_PX;
      if (sameName || collides) {
        hidden.add(block.id);
        break;
      }
    }
  }
  return hidden;
}
