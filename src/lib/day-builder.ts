// The day builder: Aucosto plans a day by its own rules, with no AI call.
//
// In order:
//  1. What's already on the day stays where it is.
//  2. Your week's pattern: the blocks you planned on this weekday the last
//     few times (newest week wins). With no such weekday yet, the usual
//     workday or weekend day (day-template.ts).
//  3. What's due by the day after.
//  4. Goals still short of their weekly hours, after everything planned for
//     the rest of the week, shared over the days left. At the hour you usually
//     do them when it's free, else wherever there's room.
//  5. The tasks you keep in Today.
// Never past 8 blocks, never on top of something, room left for drives, 15
// minutes after work, nothing of your own in weekday working hours, nothing
// after winding down. A trip or a day off stays empty, a low day too; after a
// short night only the pattern and what's due go in.
//
// It is a proposal: every row says why it's there and can be unticked. A row
// unticked twice in a row stops being offered until you plan it again, and one
// planned three times on tracked days without happening starts unticked.
//
// Pure: no DB access. Data and writes: src/lib/day-builder-data.ts.
// Tested in tests/day-builder.test.ts. Reasons: research.ts "built-day".

import {
  dayType,
  learnDayTemplate,
  planDraftFromTemplate,
  TEMPLATE_LOOKBACK_DAYS,
  TEMPLATE_MIN_BLOCKS_PER_DAY,
  type TemplateBlock,
  type TemplateSample,
} from "@/lib/day-template";
import { bedtimeForSleep } from "@/lib/health-guide";
import { durationKey, findDurationStat, formatMinutes, suggestedMinutes, type DurationStat } from "@/lib/learned-durations";
import { givePriority } from "@/lib/live-day";
import { isHomePlace } from "@/lib/location-visits";
import { isWorkBlock, PLAN_BLOCK_CAP, WORK_BUFFER_MINUTES } from "@/lib/plan-load";
import { localDayKey } from "@/lib/plan-baseline";
import { driveMinutes, matchPlace } from "@/lib/places-travel";
import type { SavedPlaceRecord } from "@/lib/places-sync";
import {
  FIT_DAY_END,
  FIT_FUTURE_START_HOUR,
  fitTasksIntoDay,
  orderForFit,
  partTitle,
  unplacedReasonText,
  type BusyWindow,
  type FitDurationSource,
  type FitTask,
  type UnplacedReason,
} from "@/lib/task-fit";

/** How far back the same weekday is looked for. */
export const PATTERN_WEEKS = 4;
/** Shortest and longest block given to a goal that's short of its hours. */
export const GOAL_BLOCK_MIN = 30;
export const GOAL_BLOCK_MAX = 90;
/** At most this many goals topped up a day, so the day keeps free time. */
export const GOAL_BLOCKS_A_DAY = 2;
/** At most this many Today tasks that aren't due. */
export const OPEN_TASKS_A_DAY = 2;
/** Left out this many times in a row: stops being offered. */
export const SKIPS_TO_DROP = 2;
/** Planned this many times running without happening: starts unticked. */
export const MISSES_TO_ASK = 3;
/** A day with fewer tracked entries says nothing about what was missed. */
export const TRACKED_DAY_ENTRIES = 3;
/** Sessions needed before a goal has a usual hour. */
export const USUAL_HOUR_SESSIONS = 5;
/** A goal's block starts at most this far outside the hours it has had before. */
export const GOAL_HOURS_SLACK = 120;
/** With no history yet: from this hour on days off work, after the job on weekdays. */
const NEW_GOAL_FROM_HOUR = 9;

/** Minutes left before the next block. */
const NEXT_BLOCK_GAP = 5;

const MINUTE = 60_000;
/** The job and the drive home, on weekdays: not offered for your own things. */
const JOB_FROM = { hour: 8, minute: 0 };
const JOB_TO = { hour: 18, minute: 30 };
/** A work block this long holds the day's work tasks. */
const WORK_DAY_MINUTES = 180;
const WIND_DOWN = /\b(wind[- ]?down|bed ?time|lights out|sleep|(?:in|to) bed)\b/i;

export type BuilderItem = {
  title: string;
  startsAt: Date;
  endsAt: Date;
  location?: string | null;
  /** From a linked calendar: takes time, but isn't one of your blocks. */
  mirrored: boolean;
};

export type BuilderGoal = {
  id: string;
  name: string;
  /** What you usually do for it, so tracked time counts. */
  title: string;
  /** This week's hours for it, less what's tracked. */
  leftMinutes: number;
  /** 0 to 1, how far along the week is. */
  share: number;
  /** Minutes after midnight you usually start, or null with too few sessions. */
  usualStart: number | null;
  /** The hours it can start in, from when you've done or planned it. Null with no history. */
  hours?: { from: number; to: number } | null;
};

export type BuilderTask = FitTask & { minutes: number; source: FitDurationSource; due: boolean };

/** Days that get no plan, and why. */
export type QuietReason = "trip" | "rest" | "low";

export type BuiltKind = "pattern" | "due" | "goal" | "task";

export type BuiltRow = {
  /** Stable within the day. */
  key: string;
  kind: BuiltKind;
  title: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
  /** "Planned on your last 2 Mondays", "Dash is 3h short this week". */
  why: string;
  /** Starts ticked. */
  picked: boolean;
  taskId?: string;
  goalId?: string;
};

export type BuiltDay = {
  day: string;
  quiet: QuietReason | null;
  /** The day already had a plan, so the pattern stays out of it. */
  planned: boolean;
  rows: BuiltRow[];
  /** What didn't make it, in plain words. */
  leftOut: string[];
  /** Said once under the plan: bedtime, tasks that live inside work. */
  notes: string[];
};

export type BuildInput = {
  day: Date;
  now: Date;
  /** Blocks you planned before the day, days off left out. */
  samples: TemplateSample[];
  /** Everything on the calendar from now to the end of the day's week. */
  items: BuilderItem[];
  stats: DurationStat[];
  goals: BuilderGoal[];
  /** Which goal a block counts toward. */
  goalOf: (title: string) => string | null;
  tasks: BuilderTask[];
  restDays: ReadonlySet<string>;
  tripDays?: ReadonlySet<string>;
  lowDay?: boolean;
  /** Last night was short (only matters when planning today). */
  shortNight?: boolean;
  places?: SavedPlaceRecord[];
  /** Pattern keys that stopped being offered (droppedKeys). */
  dropped?: ReadonlySet<string>;
  /** Pattern keys planned again and again without happening (missedKeys). */
  missed?: ReadonlySet<string>;
};

function startOf(date: Date, offsetDays = 0): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + offsetDays);
  return day;
}

function at(day: Date, hour: number, minute = 0): Date {
  const value = new Date(day);
  value.setHours(hour, minute, 0, 0);
  return value;
}

const lengthOf = (span: { startsAt: Date; endsAt: Date }) =>
  Math.round((span.endsAt.getTime() - span.startsAt.getTime()) / MINUTE);
const minuteOf = (date: Date) => date.getHours() * 60 + date.getMinutes();
const weekdayName = (date: Date) => date.toLocaleDateString("en-US", { weekday: "long" });

function clock(minutes: number): string {
  return new Date(2000, 0, 1, 0, minutes).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// ── The week's pattern ─────────────────────────────────────────────────────

export type PatternBlock = TemplateBlock & {
  why: string;
  /** Planned once so far, so it's offered but not ticked. */
  once: boolean;
};

/**
 * The blocks this weekday usually holds. The newest planned day of the same
 * weekday (within four weeks) sets the list and the times, so a change made
 * last week shows up right away and a block dropped last week stays dropped.
 * A block seen only once anywhere comes unticked, unless it feeds a goal.
 */
export function weekdayPattern(
  samples: TemplateSample[],
  target: Date,
  goalOf: (title: string) => string | null = () => null,
): PatternBlock[] {
  const targetDay = startOf(target);
  const oldest = startOf(target, -7 * PATTERN_WEEKS).getTime();
  const byDay = new Map<string, TemplateSample[]>();
  for (const sample of samples) {
    if (!sample.key || sample.startsAt < new Date(oldest) || sample.startsAt >= targetDay) continue;
    const key = localDayKey(sample.startsAt);
    byDay.set(key, [...(byDay.get(key) ?? []), sample]);
  }
  for (const [key, list] of byDay) {
    if (list.length < TEMPLATE_MIN_BLOCKS_PER_DAY) byDay.delete(key);
    else list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }
  const same = [...byDay.entries()]
    .filter(([, list]) => list[0]!.startsAt.getDay() === target.getDay())
    .sort(([a], [b]) => (a < b ? 1 : -1));
  const latest = same[0]?.[1];
  if (!latest) {
    const template = learnDayTemplate(samples, target);
    const noun = dayType(target) === "weekend" ? "weekend days" : "workdays";
    return template.blocks.map((block) => ({
      ...block,
      once: false,
      why: `Planned on ${block.days} of your last ${Math.min(template.daysSeen, TEMPLATE_LOOKBACK_DAYS)} ${noun}`,
    }));
  }
  const daysWith = (days: TemplateSample[][], key: string) =>
    days.filter((list) => list.some((sample) => sample.key === key)).length;
  const sameDays = same.map(([, list]) => list);
  const allDays = [...byDay.values()];
  const name = weekdayName(target);
  const seen = new Map<string, number>();
  return latest.map((sample): PatternBlock => {
    const index = seen.get(sample.key) ?? 0;
    seen.set(sample.key, index + 1);
    const weeks = daysWith(sameDays, sample.key);
    const days = daysWith(allDays, sample.key);
    const once = days < 2 && !goalOf(sample.title);
    return {
      slot: `${sample.key}#${index}`,
      key: sample.key,
      title: sample.title,
      days: weeks,
      startMinute: minuteOf(sample.startsAt),
      plannedMinutes: lengthOf(sample),
      once,
      why: weeks > 1 ? `Planned on your last ${weeks} ${name}s` : once ? `Only last ${name} so far` : `Planned last ${name}`,
    };
  });
}

/**
 * Longer when it really takes longer, but only into free time: a block never
 * pushes the next one, and one you planned longer keeps its length.
 */
function sizePattern(blocks: PatternBlock[], stats: DurationStat[]): PatternBlock[] {
  return blocks.map((block, index) => {
    const usual = suggestedMinutes(findDurationStat(stats, block.title), block.plannedMinutes, { safe: true }).minutes;
    const next = blocks[index + 1];
    const room = next ? next.startMinute - block.startMinute : block.plannedMinutes;
    const longer = Math.floor(Math.min(usual, room) / 5) * 5;
    return { ...block, plannedMinutes: Math.max(block.plannedMinutes, longer) };
  });
}

export type DraftSkips = {
  at: Date;
  /** Pattern keys that were offered, and the ones left out. */
  offered: string[];
  skipped: string[];
};

/** Keys left out of the last two drafts that offered them, and not planned since. */
export function droppedKeys(drafts: DraftSkips[], samples: TemplateSample[]): Set<string> {
  const newest = [...drafts].sort((a, b) => b.at.getTime() - a.at.getTime());
  const out = new Set<string>();
  for (const key of new Set(newest.flatMap((draft) => draft.skipped))) {
    const last = newest.filter((draft) => draft.offered.includes(key)).slice(0, SKIPS_TO_DROP);
    if (last.length < SKIPS_TO_DROP || last.some((draft) => !draft.skipped.includes(key))) continue;
    const since = last[last.length - 1]!.at;
    if (samples.some((sample) => sample.key === key && sample.startsAt > since)) continue;
    out.add(key);
  }
  return out;
}

/**
 * Keys whose last three planned times came and went without tracked time.
 * Only days with real tracking count: a day nobody tracked isn't a miss.
 */
export function missedKeys(
  samples: TemplateSample[],
  entries: Array<{ label: string; startedAt: Date }>,
  now: Date,
  /** One key per activity, joined names included. */
  keyOf: (title: string) => string = durationKey,
): Set<string> {
  const tracked = new Map<string, string[]>();
  for (const entry of entries) {
    const day = localDayKey(entry.startedAt);
    tracked.set(day, [...(tracked.get(day) ?? []), keyOf(entry.label)]);
  }
  const byKey = new Map<string, TemplateSample[]>();
  for (const sample of samples) {
    if (!sample.key || sample.endsAt > now) continue;
    if ((tracked.get(localDayKey(sample.startsAt))?.length ?? 0) < TRACKED_DAY_ENTRIES) continue;
    byKey.set(sample.key, [...(byKey.get(sample.key) ?? []), sample]);
  }
  const out = new Set<string>();
  for (const [key, list] of byKey) {
    const last = list.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()).slice(0, MISSES_TO_ASK);
    if (last.length < MISSES_TO_ASK) continue;
    if (last.every((sample) => !tracked.get(localDayKey(sample.startsAt))!.includes(keyOf(sample.title)))) out.add(key);
  }
  return out;
}

// ── Goals ──────────────────────────────────────────────────────────────────

/**
 * What each goal still needs from `day`: its hours left, less everything
 * planned (or usually planned) on the other days left, shared over the days
 * that remain. 0 when the rest of the week covers it.
 */
export function goalMinutesFor(input: {
  goal: BuilderGoal;
  /** Minutes already going to it on the other days left this week. */
  aheadMinutes: number;
  /** Minutes already going to it on the day itself. */
  onDayMinutes: number;
  /** Days left this week that aren't days off, the day itself included. */
  daysLeft: number;
}): number {
  const short = input.goal.leftMinutes - input.aheadMinutes - input.onDayMinutes;
  // Less than one block short isn't worth another one.
  if (short < GOAL_BLOCK_MIN) return 0;
  const share = Math.ceil(short / Math.max(1, input.daysLeft) / 5) * 5;
  return Math.min(GOAL_BLOCK_MAX, Math.max(GOAL_BLOCK_MIN, share));
}

/** The middle start of a goal's sessions, once there are enough of them. */
export function usualStartMinute(starts: Date[]): number | null {
  if (starts.length < USUAL_HOUR_SESSIONS) return null;
  const minutes = starts.map(minuteOf).sort((a, b) => a - b);
  return Math.round(minutes[Math.floor(minutes.length / 2)]! / 15) * 15;
}

/** When a goal's block may start: the hours it has had, give or take two. */
export function goalHours(starts: Date[]): { from: number; to: number } | null {
  if (starts.length === 0) return null;
  const minutes = starts.map(minuteOf);
  return {
    from: Math.max(0, Math.min(...minutes) - GOAL_HOURS_SLACK),
    to: Math.min(24 * 60, Math.max(...minutes) + GOAL_HOURS_SLACK),
  };
}

// ── The day ────────────────────────────────────────────────────────────────

const covers = (item: { startsAt: Date }, day: Date) => localDayKey(item.startsAt) === localDayKey(day);
const ownOn = (items: BuilderItem[], day: Date) => items.filter((item) => !item.mirrored && covers(item, day));

/** A day counts as planned with as many blocks as it takes to learn from it. */
export function hasPlan(items: BuilderItem[], day: Date): boolean {
  return ownOn(items, day).length >= TEMPLATE_MIN_BLOCKS_PER_DAY;
}

/** Busy time for a block, with the drive there and back when it's away from home. */
function busyFor(item: BuilderItem, places: SavedPlaceRecord[]): BusyWindow {
  const home = places.find((place) => isHomePlace(place.name));
  const place = home ? (matchPlace(item.location, places) ?? matchPlace(item.title, places)) : null;
  const drive = home && place && place.id !== home.id ? driveMinutes(home, place) : 0;
  const after = isWorkBlock(item.title) ? WORK_BUFFER_MINUTES : undefined;
  return {
    startsAt: new Date(item.startsAt.getTime() - drive * MINUTE),
    endsAt: item.endsAt,
    ...(drive || after ? { bufferAfterMinutes: Math.max(drive, after ?? 5) } : {}),
  };
}

export function buildDay(input: BuildInput): BuiltDay {
  const day = startOf(input.day);
  const dayKey = localDayKey(day);
  const planned = hasPlan(input.items, day);
  const empty = (quiet: QuietReason | null): BuiltDay => ({
    day: dayKey,
    quiet,
    planned,
    rows: [],
    leftOut: [],
    notes: [],
  });
  if (day < startOf(input.now)) return empty(null);
  if (input.tripDays?.has(dayKey)) return empty("trip");
  if (input.restDays.has(dayKey)) return empty("rest");
  if (input.lowDay) return empty("low");

  const places = input.places ?? [];
  const dropped = input.dropped ?? new Set<string>();
  const patternFor = (target: Date) =>
    weekdayPattern(input.samples, target, input.goalOf).filter((block) => !dropped.has(block.key));

  const onDay = input.items.filter((item) => covers(item, day));
  // A night event reaching into the morning still takes the morning.
  const touching = input.items.filter((item) => item.startsAt < startOf(day, 1) && item.endsAt > day);
  const own = ownOn(input.items, day);
  const rows: BuiltRow[] = [];
  const leftOut: string[] = [];
  const notes: string[] = [];

  // 2. The pattern, unless the day already has a plan of its own.
  if (!planned) {
    const pattern = sizePattern(patternFor(day), input.stats);
    const bySlot = new Map(pattern.map((block) => [block.slot, block]));
    const draft = planDraftFromTemplate({
      template: { dayType: dayType(day), daysSeen: 1, blocks: pattern },
      target: day,
      existing: own.map((item) => ({ key: durationKey(item.title) })),
      stats: [],
      busy: touching,
      notBefore: input.now,
    });
    for (const block of draft.blocks) {
      const from = bySlot.get(block.slot)!;
      const missed = input.missed?.has(from.key) ?? false;
      rows.push({
        key: `pattern:${block.slot}`,
        kind: "pattern",
        title: block.title,
        startsAt: block.startsAt,
        endsAt: block.endsAt,
        minutes: block.minutes,
        why: missed
          ? `Planned ${MISSES_TO_ASK} times, not tracked once. Still want it?`
          : block.shifted
            ? `${from.why}, later than usual`
            : from.why,
        picked: !from.once && !missed,
        goalId: input.goalOf(block.title) ?? undefined,
      });
    }
    for (const block of draft.leftOut) leftOut.push(`${block.title}: something's already there.`);
    // Over the cap, the least important ones start unticked.
    const over = own.length + rows.filter((row) => row.picked).length - PLAN_BLOCK_CAP;
    if (over > 0) {
      const giving = rows
        .filter((row) => row.picked)
        .sort((a, b) => givePriority(a.title) - givePriority(b.title) || a.minutes - b.minutes)
        .slice(0, over);
      for (const row of giving) {
        row.picked = false;
        row.why = `Over ${PLAN_BLOCK_CAP} blocks, so left unticked`;
      }
    }
  }

  // Where the rest may go.
  const asItem = (row: BuiltRow): BuilderItem => ({ ...row, mirrored: false });
  const spans = [...touching, ...rows.map(asItem)];
  const busy = spans.map((item) => busyFor(item, places));
  const weekday = day.getDay() >= 1 && day.getDay() <= 5;
  const job: BusyWindow = {
    startsAt: at(day, JOB_FROM.hour, JOB_FROM.minute),
    endsAt: at(day, JOB_TO.hour, JOB_TO.minute),
    bufferAfterMinutes: 0,
  };
  const firstStart = Math.min(at(day, FIT_FUTURE_START_HOUR).getTime(), ...spans.filter((s) => s.startsAt >= day).map((s) => s.startsAt.getTime()));
  const windDown = spans
    .filter((item) => item.startsAt >= at(day, 18) && WIND_DOWN.test(item.title))
    .map((item) => item.startsAt.getTime());
  const dayEnd = new Date(Math.min(at(day, FIT_DAY_END.hour, FIT_DAY_END.minute).getTime(), ...windDown));

  const blocksSoFar = () => own.length + rows.filter((row) => row.picked).length;
  type Placed = { ok: true; rows: BuiltRow[] } | { ok: false; reason: UnplacedReason };
  const place = (
    task: FitTask & { minutes: number; source: FitDurationSource },
    kind: BuiltKind,
    why: string,
    goal?: { id: string; from: Date; until: Date },
  ): Placed => {
    const aroundJob = weekday && !task.work;
    // Time to get to whatever comes next, longer after work.
    const pad = (isWorkBlock(task.title) ? WORK_BUFFER_MINUTES : NEXT_BLOCK_GAP) * MINUTE;
    const ahead = busy.map((window) => ({ ...window, startsAt: new Date(window.startsAt.getTime() - pad) }));
    const from = new Date(Math.max(firstStart, goal?.from.getTime() ?? 0));
    const until = new Date(Math.min(dayEnd.getTime(), goal ? goal.until.getTime() + task.minutes * MINUTE : Infinity));
    const result = fitTasksIntoDay({
      tasks: [task],
      busy: aroundJob ? [...ahead, job] : ahead,
      day,
      now: input.now,
      dayStart: from,
      dayEnd: until,
      blocksOnDay: blocksSoFar(),
    });
    if (result.placed.length === 0) return { ok: false, reason: result.unplaced[0]?.reason ?? "no_room" };
    const added = result.placed.map((block): BuiltRow => ({
      key: `${kind}:${task.id}${block.part ? `:${block.part.index}` : ""}`,
      kind,
      title: partTitle(block.title, block.part),
      startsAt: block.startsAt,
      endsAt: block.endsAt,
      minutes: block.minutes,
      why,
      picked: true,
      ...(kind === "goal" ? { goalId: goal?.id } : { taskId: task.id }),
    }));
    for (const row of added) {
      rows.push(row);
      busy.push({ startsAt: row.startsAt, endsAt: row.endsAt, ...(task.work || isWorkBlock(task.title) ? { bufferAfterMinutes: WORK_BUFFER_MINUTES } : {}) });
    }
    return { ok: true, rows: added };
  };

  // Work tasks live inside a long work block, not beside it.
  const workBlock = weekday
    ? spans.find((item) => isWorkBlock(item.title) && lengthOf(item) >= WORK_DAY_MINUTES && item.startsAt < job.endsAt && item.endsAt > job.startsAt)
    : undefined;
  const insideWork: string[] = [];
  const placeTask = (task: BuilderTask, why: string): boolean => {
    if (task.work && workBlock) {
      insideWork.push(task.title);
      return false;
    }
    const kind = task.due ? "due" : "task";
    const result = place(task, kind, why);
    if (!result.ok) leftOut.push(`${task.title}: ${lowerFirst(unplacedReasonText(result.reason))}`);
    return result.ok;
  };

  // 3. What's due.
  const due = orderForFit(input.tasks.filter((task) => task.due));
  for (const task of due) placeTask(task, dueWhy(task.dueOn ?? null, dayKey));

  if (!input.shortNight) {
    // 4. Goals short of their hours.
    const today = startOf(input.now);
    const others: Date[] = [];
    for (let cursor = startOf(day, -((day.getDay() + 6) % 7)), i = 0; i < 7; i += 1, cursor = startOf(cursor, 1)) {
      if (cursor >= today && localDayKey(cursor) !== dayKey) others.push(cursor);
    }
    const daysLeft = 1 + others.filter((other) => other > day && !input.restDays.has(localDayKey(other))).length;
    const toward = (list: Array<{ title: string; startsAt: Date; endsAt: Date }>) => {
      const sums = new Map<string, number>();
      for (const item of list) {
        const goal = input.goalOf(item.title);
        if (goal) sums.set(goal, (sums.get(goal) ?? 0) + lengthOf(item));
      }
      return sums;
    };
    const ahead = toward(
      others.flatMap((other) => {
        const real = input.items.filter((item) => covers(item, other) && item.startsAt >= input.now);
        if (hasPlan(input.items, other) || other <= today || input.restDays.has(localDayKey(other))) return real;
        const keys = new Set(real.map((item) => durationKey(item.title)));
        return [
          ...real,
          ...patternFor(other)
            .filter((block) => !block.once && !input.missed?.has(block.key) && !keys.has(block.key))
            .map((block) => ({
              title: block.title,
              startsAt: at(other, 0, block.startMinute),
              endsAt: at(other, 0, block.startMinute + block.plannedMinutes),
            })),
        ];
      }),
    );
    const here = toward([
      ...onDay.filter((item) => item.startsAt >= input.now),
      ...rows.filter((row) => row.picked),
    ]);
    let given = 0;
    for (const goal of [...input.goals].sort((a, b) => a.share - b.share || b.leftMinutes - a.leftMinutes)) {
      if (given >= GOAL_BLOCKS_A_DAY) break;
      const minutes = goalMinutesFor({
        goal,
        aheadMinutes: ahead.get(goal.id) ?? 0,
        onDayMinutes: here.get(goal.id) ?? 0,
        daysLeft,
      });
      if (minutes === 0) continue;
      const short = goal.leftMinutes - (ahead.get(goal.id) ?? 0) - (here.get(goal.id) ?? 0);
      const why = `${goal.name} is ${formatMinutes(short)} short this week`;
      const task = { id: goal.id, title: goal.title, estimatedMinutes: minutes, minutes, source: "estimate" as const };
      const hours = goal.hours ?? { from: weekday ? JOB_TO.hour * 60 + JOB_TO.minute : NEW_GOAL_FROM_HOUR * 60, to: 24 * 60 };
      const from = at(day, 0, hours.from);
      const until = at(day, 0, hours.to);
      let result: Placed | null = null;
      // Its usual hour first, then anywhere in the hours it has had before.
      for (const start of goal.usualStart === null ? [from] : [at(day, 0, goal.usualStart), from]) {
        // Half an hour beats nothing when the full length doesn't fit.
        for (const length of new Set([minutes, GOAL_BLOCK_MIN])) {
          result = place({ ...task, minutes: length }, "goal", why, { id: goal.id, from: start, until });
          if (result.ok) break;
        }
        if (result?.ok) break;
      }
      if (result?.ok) given += 1;
      else if (result) leftOut.push(`${goal.name}, ${formatMinutes(short)} short this week: ${lowerFirst(unplacedReasonText(result.reason))}`);
    }

    // 5. Today's other tasks, a couple at most.
    let open = 0;
    for (const task of input.tasks.filter((item) => !item.due)) {
      if (open >= OPEN_TASKS_A_DAY || blocksSoFar() >= PLAN_BLOCK_CAP) break;
      if (placeTask(task, "In Today on your Do List")) open += 1;
    }
  } else {
    notes.push("Short night, so only your usual blocks and what's due.");
  }

  rows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  if (insideWork.length > 0) notes.push(`Inside ${workBlock!.title}: ${insideWork.join(", ")}.`);
  // Tomorrow's first block sets tonight's bedtime.
  const first = [...own, ...rows.filter((row) => row.picked)].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  if (first && rows.length > 0 && day > input.now && minuteOf(first.startsAt) <= 9 * 60) {
    const wake = minuteOf(first.startsAt);
    notes.push(`${first.title} at ${clock(wake)}: in bed by ${clock(bedtimeForSleep(wake))} the night before for 7 hours of sleep.`);
  }
  return { day: dayKey, quiet: null, planned, rows, leftOut, notes };
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function dueWhy(dueOn: string | null, dayKey: string): string {
  if (!dueOn) return "Due";
  if (dueOn < dayKey) return "Overdue";
  if (dueOn === dayKey) return "Due that day";
  return "Due the day after";
}

/** A row as an item on the day, for building the next day after this one. */
export function rowsAsItems(rows: BuiltRow[]): BuilderItem[] {
  return rows
    .filter((row) => row.picked)
    .map((row) => ({ title: row.title, startsAt: row.startsAt, endsAt: row.endsAt, mirrored: false }));
}

/** "Workout 4:30 AM, Dash 5:50 AM and 4 more". */
export function builtSummary(rows: Array<Pick<BuiltRow, "title" | "startsAt">>): string {
  const names = rows.slice(0, 2).map((row) => `${row.title} ${clock(minuteOf(row.startsAt))}`);
  const more = rows.length - names.length;
  return more > 0 ? `${names.join(", ")} and ${more} more` : names.join(" and ");
}

export type RowWindow = { startsAt: Date; endsAt: Date };

/** Check picked rows before writing them. Returns an error to show, or null. */
export function checkBuiltRows(rows: RowWindow[], busy: RowWindow[], day: Date): string | null {
  if (rows.length === 0) return "Tick a block to add it.";
  const from = startOf(day);
  const to = startOf(day, 1);
  for (const [index, row] of rows.entries()) {
    if (!(row.endsAt > row.startsAt) || row.startsAt < from || row.endsAt > to) return "Those times don't look right.";
    const clash = [...rows.slice(index + 1), ...busy].some(
      (other) => other.startsAt < row.endsAt && other.endsAt > row.startsAt,
    );
    if (clash) return "Your day changed since this was drafted. Look again.";
  }
  return null;
}
