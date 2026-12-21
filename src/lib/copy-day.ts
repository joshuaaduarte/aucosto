// "Copy a day you planned": when the usual day is thin (few blocks repeat on
// 4 of 6 days), a day you planned yourself is a better start than a blank
// one. Offers your last few planned days of the same kind (workday or
// weekend); blocks you keep planning come ticked, one-offs don't.
//
// Placement reuses planDraftFromTemplate, so a copied block never lands on
// something already on the day. Pure: no DB access. Tested in
// tests/copy-day.test.ts.

import {
  dayType,
  planDraftFromTemplate,
  TEMPLATE_MIN_BLOCKS_PER_DAY,
  type BusySpan,
  type DraftPlan,
  type TemplateSample,
} from "@/lib/day-template";
import { localDayKey } from "@/lib/plan-baseline";

export const COPY_DAYS_OFFERED = 3;
/** Planned on at least this many days: something you do, not a one-off. */
export const COPY_REPEAT_DAYS = 2;

export type CopySample = TemplateSample & { id: string };
export type CopyBlock = CopySample & {
  /** On two or more planned days, so it starts ticked. */
  repeats: boolean;
};
export type CopyDay = { day: string; date: Date; blocks: CopyBlock[] };

function groupPlannedDays(samples: CopySample[], before: string): Map<string, CopySample[]> {
  const byDay = new Map<string, CopySample[]>();
  for (const sample of samples) {
    const day = localDayKey(sample.startsAt);
    if (day >= before) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), sample]);
  }
  for (const [day, list] of byDay) {
    if (list.length < TEMPLATE_MIN_BLOCKS_PER_DAY) byDay.delete(day);
    else list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }
  return byDay;
}

/** Your latest planned days like `target`, newest first. */
export function pickCopyDays(samples: CopySample[], target: Date): CopyDay[] {
  const planned = groupPlannedDays(samples, localDayKey(target));
  const daysByKey = new Map<string, number>();
  for (const list of planned.values()) {
    for (const key of new Set(list.map((sample) => sample.key).filter(Boolean))) {
      daysByKey.set(key, (daysByKey.get(key) ?? 0) + 1);
    }
  }
  return [...planned.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .flatMap(([day, list]) => {
      const date = list[0]?.startsAt;
      return date && dayType(date) === dayType(target) ? [{ day, date, list }] : [];
    })
    .slice(0, COPY_DAYS_OFFERED)
    .map(({ day, date, list }) => ({
      day,
      date,
      blocks: list.map((sample) => ({
        ...sample,
        repeats: (daysByKey.get(sample.key) ?? 0) >= COPY_REPEAT_DAYS,
      })),
    }));
}

/**
 * Only what could still be added to `target`: blocks whose hour has passed
 * and names already on the day drop out, so the count on the button is true.
 */
export function openCopyDays(
  days: CopyDay[],
  input: { target: Date; existing: Array<{ key: string }>; notBefore?: Date },
): CopyDay[] {
  return days.flatMap((source) => {
    const left = new Map<string, number>();
    for (const { key } of input.existing) left.set(key, (left.get(key) ?? 0) + 1);
    const blocks = source.blocks.filter((block) => {
      const taken = left.get(block.key) ?? 0;
      if (taken > 0) {
        left.set(block.key, taken - 1);
        return false;
      }
      const start = new Date(input.target);
      start.setHours(block.startsAt.getHours(), block.startsAt.getMinutes(), 0, 0);
      return !input.notBefore || start >= input.notBefore;
    });
    return blocks.length > 0 ? [{ ...source, blocks }] : [];
  });
}

/** Lay the picked blocks onto `target` at the same times and lengths. */
export function planDayCopy(input: {
  source: CopyDay;
  /** Ids of the picked blocks. */
  picked: ReadonlySet<string>;
  target: Date;
  busy: BusySpan[];
}): DraftPlan {
  const seen = new Map<string, number>();
  const blocks = input.source.blocks
    .filter((block) => input.picked.has(block.id))
    .map((block) => {
      const index = seen.get(block.key) ?? 0;
      seen.set(block.key, index + 1);
      return {
        slot: `${block.key}#${index}`,
        key: block.key,
        title: block.title,
        days: 1,
        startMinute: block.startsAt.getHours() * 60 + block.startsAt.getMinutes(),
        plannedMinutes: Math.round((block.endsAt.getTime() - block.startsAt.getTime()) / 60_000),
      };
    });
  return planDraftFromTemplate({
    template: { dayType: dayType(input.target), daysSeen: 1, blocks },
    target: input.target,
    // Names already there and past hours are gone from the source (openCopyDays).
    existing: [],
    // The day you planned, as you planned it: no resizing from history.
    stats: [],
    busy: input.busy,
  });
}
