// Your usual day, learned from your own calendar: the blocks that keep
// showing up on the same kind of day (workday or weekend), at their usual
// time, sized by how long they really take (learned-durations.ts).
//
// Data minimum: a block joins the template only once it was planned on at
// least 4 of the last 6 matching days. Until then nothing is drafted and the
// app says it's still learning.
//
// Pure: no DB access. Tested in tests/day-template.test.ts.

import { formatMinutes, median, suggestedMinutes, type DurationStat } from "@/lib/learned-durations";
import { localDayKey } from "@/lib/plan-baseline";

/** Planned on at least this many of the recent matching days. */
export const TEMPLATE_MIN_DAYS = 4;
/** How many recent matching days are looked at. */
export const TEMPLATE_LOOKBACK_DAYS = 6;
/**
 * A day counts as planned only with at least this many blocks. A day with
 * one block (a single event filed for you) isn't a plan, and counting it
 * pushed real planned days out of the 6-day window (Dec 2026: 7 of 21 days
 * had one block).
 */
export const TEMPLATE_MIN_BLOCKS_PER_DAY = 3;

export type DayType = "workday" | "weekend";

export function dayType(date: Date): DayType {
  const day = date.getDay();
  return day === 0 || day === 6 ? "weekend" : "workday";
}

/** One planned block in the past, at its original (planned) window. */
export type TemplateSample = {
  key: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
};

export type TemplateBlock = {
  /** durationKey plus which occurrence of it in the day (Dash twice a day). */
  slot: string;
  key: string;
  /** The most recent title used. */
  title: string;
  /** Matching days it was planned on. */
  days: number;
  /** Usual local start, minutes after midnight (median). */
  startMinute: number;
  /** Usual planned length (median). */
  plannedMinutes: number;
};

export type DayTemplate = {
  dayType: DayType;
  /** Recent matching days that had any plan (at most the lookback). */
  daysSeen: number;
  blocks: TemplateBlock[];
};

const minuteOfDay = (date: Date) => date.getHours() * 60 + date.getMinutes();
const minutesBetween = (start: Date, end: Date) =>
  Math.round((end.getTime() - start.getTime()) / 60_000);

/** Learn the usual blocks for `target`'s kind of day from earlier days. */
export function learnDayTemplate(
  samples: TemplateSample[],
  target: Date,
  options: { minBlocksPerDay?: number } = {},
): DayTemplate {
  const minBlocks = options.minBlocksPerDay ?? TEMPLATE_MIN_BLOCKS_PER_DAY;
  const type = dayType(target);
  const targetKey = localDayKey(target);
  const byDay = new Map<string, TemplateSample[]>();
  for (const sample of samples) {
    if (!sample.key) continue;
    const day = localDayKey(sample.startsAt);
    if (day >= targetKey || dayType(sample.startsAt) !== type) continue;
    const list = byDay.get(day) ?? [];
    list.push(sample);
    byDay.set(day, list);
  }
  const days = [...byDay.keys()]
    .filter((day) => byDay.get(day)!.length >= minBlocks)
    .sort()
    .reverse()
    .slice(0, TEMPLATE_LOOKBACK_DAYS);

  // Slot = key + occurrence index within the day, so a block planned twice a
  // day (Dash morning and evening) becomes two template blocks.
  const slots = new Map<string, { key: string; samples: TemplateSample[]; days: Set<string> }>();
  for (const day of days) {
    const seen = new Map<string, number>();
    const list = byDay.get(day)!.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    for (const sample of list) {
      const index = seen.get(sample.key) ?? 0;
      seen.set(sample.key, index + 1);
      const slot = `${sample.key}#${index}`;
      const entry = slots.get(slot) ?? { key: sample.key, samples: [], days: new Set<string>() };
      entry.samples.push(sample);
      entry.days.add(day);
      slots.set(slot, entry);
    }
  }

  const blocks: TemplateBlock[] = [];
  for (const [slot, entry] of slots) {
    if (entry.days.size < TEMPLATE_MIN_DAYS) continue;
    const newest = entry.samples.reduce((a, b) => (b.startsAt > a.startsAt ? b : a));
    blocks.push({
      slot,
      key: entry.key,
      title: newest.title,
      days: entry.days.size,
      startMinute: Math.round(median(entry.samples.map((s) => minuteOfDay(s.startsAt)))!),
      plannedMinutes: Math.round(
        median(entry.samples.map((s) => minutesBetween(s.startsAt, s.endsAt)))!,
      ),
    });
  }
  blocks.sort((a, b) => a.startMinute - b.startMinute);
  return { dayType: type, daysSeen: days.length, blocks };
}

export type DraftBlock = {
  /** The template block it came from. */
  slot: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  minutes: number;
  /** Where the length came from: your history, or the length you usually plan. */
  source: "history" | "plan";
  /** Pushed later because the block before it usually runs long. */
  shifted: boolean;
};

/** Something already on the day that a drafted block must not land on. */
export type BusySpan = { startsAt: Date; endsAt: Date };

/** A usual block slides at most this far past its usual start to find room. */
export const DRAFT_MAX_SLIDE_MINUTES = 90;

export type DraftPlan = {
  blocks: DraftBlock[];
  /** Usual blocks left out because the day already holds something there. */
  leftOut: Array<{ title: string; usualStart: Date; slot?: string }>;
};

const STEP_MS = 5 * 60_000;
const roundUpTo5 = (ms: number) => Math.ceil(ms / STEP_MS) * STEP_MS;

/**
 * Tomorrow's draft: each template block at its usual time, sized by how long
 * it really takes. A block that would overlap the one before it starts when
 * that one usually ends. Blocks already on the day (same name) are skipped,
 * and nothing lands on top of what's already there (meetings from linked
 * calendars, blocks you typed, tracked time): a usual block slides to the
 * next gap within 90 minutes, else it's left out and named.
 */
export function planDraftFromTemplate(input: {
  template: DayTemplate;
  target: Date;
  existing: Array<{ key: string }>;
  stats: DurationStat[];
  /** Leave out blocks that usually start before this (drafting today). */
  notBefore?: Date;
  /** Everything already on the day, whatever its name. */
  busy?: BusySpan[];
}): DraftPlan {
  const day = new Date(input.target);
  day.setHours(0, 0, 0, 0);
  const already = new Map<string, number>();
  for (const block of input.existing) already.set(block.key, (already.get(block.key) ?? 0) + 1);

  const endOfDay = new Date(day);
  endOfDay.setDate(endOfDay.getDate() + 1);
  const busy = (input.busy ?? [])
    .filter((span) => span.endsAt > span.startsAt)
    .map((span) => ({ start: span.startsAt.getTime(), end: span.endsAt.getTime() }));

  const drafts: DraftBlock[] = [];
  const leftOut: DraftPlan["leftOut"] = [];
  let cursor = day.getTime();
  for (const block of input.template.blocks) {
    const occurrence = Number(block.slot.split("#")[1] ?? 0);
    if (occurrence < (already.get(block.key) ?? 0)) continue;
    const stat = input.stats.find((candidate) => candidate.key === block.key);
    // Plan from the long end of your history when there's enough of it
    // (the planning fallacy: the middle runs out more often than not).
    const sized = suggestedMinutes(stat, block.plannedMinutes, { safe: true });
    const usualStart = new Date(day);
    usualStart.setHours(0, block.startMinute, 0, 0);
    if (input.notBefore && usualStart < input.notBefore) continue;
    const lengthMs = sized.minutes * 60_000;
    const baseStart = Math.max(usualStart.getTime(), cursor);
    let start = baseStart;
    // Slide past anything already on the day.
    for (let guard = 0; guard < 50; guard += 1) {
      const end = start + lengthMs;
      const clash = busy.find((span) => span.start < end && span.end > start);
      if (!clash) break;
      start = roundUpTo5(clash.end);
    }
    const end = start + lengthMs;
    const slidMinutes = (start - baseStart) / 60_000;
    const stillClashes = busy.some((span) => span.start < end && span.end > start);
    if (stillClashes || slidMinutes > DRAFT_MAX_SLIDE_MINUTES) {
      leftOut.push({ title: block.title, usualStart, slot: block.slot });
      continue;
    }
    if (end > endOfDay.getTime()) continue;
    drafts.push({
      slot: block.slot,
      title: block.title,
      startsAt: new Date(start),
      endsAt: new Date(end),
      minutes: sized.minutes,
      source: sized.source === "plan" ? "plan" : "history",
      shifted: start > usualStart.getTime(),
    });
    busy.push({ start, end });
    cursor = end;
  }
  return { blocks: drafts, leftOut };
}

/** The draft's blocks only (see planDraftFromTemplate). */
export function draftFromTemplate(
  input: Parameters<typeof planDraftFromTemplate>[0],
): DraftBlock[] {
  return planDraftFromTemplate(input).blocks;
}

/** "Left out Dash: something's already at 9:00 AM." */
export function leftOutLine(leftOut: DraftPlan["leftOut"]): string | null {
  if (leftOut.length === 0) return null;
  const names = leftOut.map((item) => item.title);
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Left out ${list}: something's already on the calendar at ${leftOut.length === 1 ? "that time" : "those times"}.`;
}

/** "Learning your usual workday · 3 of 4 days" or null once there's a template. */
export function templateLearningLine(template: DayTemplate): string | null {
  if (template.blocks.length > 0) return null;
  const noun = template.dayType === "weekend" ? "weekend day" : "workday";
  if (template.daysSeen < TEMPLATE_MIN_DAYS) {
    return `Learning your usual ${noun} · ${template.daysSeen} of ${TEMPLATE_MIN_DAYS} planned days`;
  }
  return `No block repeats on ${TEMPLATE_MIN_DAYS} of your last ${template.daysSeen} planned ${noun}s yet`;
}

/** "1h 21m · your usual" / "45m". */
export function draftLengthLabel(block: DraftBlock): string {
  return `${formatMinutes(block.minutes)}${block.source === "history" ? " · your usual" : ""}`;
}
