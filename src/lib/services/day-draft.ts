// "Draft tomorrow": your usual day (src/lib/day-template.ts) laid onto a day
// as tentative calendar blocks, sized by learned durations. Composes the
// calendar, durations and events services only — no prisma here.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  learnDayTemplate,
  planDraftFromTemplate,
  type DayTemplate,
  type DraftBlock,
  type TemplateSample,
} from "@/lib/day-template";
import { dropOldJobBlocks } from "@/lib/job-switch";
import { durationKey } from "@/lib/learned-durations";
import { isPlannableBlock, localDayKey, plannedWindow } from "@/lib/plan-baseline";
import {
  createCalendarItem,
  deleteCalendarItem,
  getCalendarItem,
  listCalendarItems,
  listPlanBaselines,
} from "@/lib/services/calendar";
import { findLatestEvent, recordEvent } from "@/lib/services/events";
import { getJobSwitch } from "@/lib/services/job-switch";
import { listBlockWork } from "@/lib/services/time-calendar";
import { listBoardProjects } from "@/lib/services/projects";
import { homeSlotNotes, nowProjectForTitle } from "@/lib/project-link";
import { isAway } from "@/lib/services/trips";
import { getLearnedDurations } from "@/lib/services/time-durations";

export const DAY_DRAFTED_EVENT = "calendar.day_drafted";

/** Enough history to cover 6 workdays or 6 weekend days. */
const HISTORY_DAYS = 6 * 7 + 7;

function startOfLocalDay(date: Date, offsetDays = 0): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + offsetDays);
  return day;
}

export type DayDraft = {
  day: string;
  template: DayTemplate;
  /** Blocks that would be added (already-planned ones are left out). */
  blocks: DraftBlock[];
  /** Usual blocks left out because something is already there. */
  leftOut: Array<{ title: string; usualStart: Date }>;
};

type DraftOptions = {
  /** Leave out blocks that usually start before this. */
  notBefore?: Date;
  /** Skip blocks of the same name already on the day (default true). */
  skipExisting?: boolean;
};

async function loadDraft(userId: string, day: Date, options: DraftOptions): Promise<DayDraft> {
  const from = startOfLocalDay(day, -HISTORY_DAYS);
  const [past, existing, stats, jobSwitch] = await Promise.all([
    listCalendarItems(userId, { from, to: day }),
    options.skipExisting === false
      ? Promise.resolve([])
      : listCalendarItems(userId, { from: day, to: startOfLocalDay(day, 1) }),
    getLearnedDurations(userId),
    getJobSwitch(userId),
  ]);
  const plannable = dropOldJobBlocks(
    past.filter((item) => item.status !== "cancelled" && isPlannableBlock(item)),
    jobSwitch,
    localDayKey(day),
  );
  const baselines = await listPlanBaselines(
    userId,
    plannable.map((item) => item.id),
  );
  const samples: TemplateSample[] = plannable.map((item) => {
    const planned = plannedWindow(item, baselines.byId.get(item.id));
    return {
      key: durationKey(item.title),
      title: item.title,
      startsAt: planned.startsAt,
      endsAt: planned.endsAt,
    };
  });
  const template = learnDayTemplate(samples, day);
  const live = existing.filter((item) => item.status !== "cancelled");
  const { blocks, leftOut } = planDraftFromTemplate({
    template,
    target: day,
    existing: live
      .filter((item) => isPlannableBlock(item))
      .map((item) => ({ key: durationKey(item.title) })),
    stats,
    notBefore: options.notBefore,
    // Whatever is on the day already, linked-calendar meetings included.
    busy: live
      .filter((item) => !item.allDay)
      .map((item) => ({ startsAt: item.startsAt, endsAt: item.endsAt })),
  });
  return { day: localDayKey(day), template, blocks, leftOut };
}

function emptyDraft(day: Date): DayDraft {
  return {
    day: localDayKey(day),
    template: { dayType: "workday", daysSeen: 0, blocks: [] },
    blocks: [],
    leftOut: [],
  };
}

/**
 * What drafting `target`'s day would add. Blocks whose usual start has
 * already passed are left out. Cosmetic read: empty on failure.
 */
export async function getDayDraft(
  userId: string,
  target: Date,
  now: Date = new Date(),
): Promise<DayDraft> {
  requireCan(userId, "calendar", "read");
  const day = startOfLocalDay(target);
  try {
    // Away on a trip: the usual day is a home day.
    if (await isAway(userId, day)) return emptyDraft(day);
    return await loadDraft(userId, day, { notBefore: now });
  } catch (error) {
    console.error("[day-draft] load failed", error);
    return emptyDraft(day);
  }
}

/**
 * The whole usual day for `target`, past hours included, whatever is already
 * on the calendar (quiet-day filling lays it under what really happened).
 * Cosmetic read: empty on failure.
 */
export async function getUsualDay(userId: string, target: Date): Promise<DayDraft> {
  requireCan(userId, "calendar", "read");
  const day = startOfLocalDay(target);
  try {
    return await loadDraft(userId, day, { skipExisting: false });
  } catch (error) {
    console.error("[day-draft] usual day load failed", error);
    return emptyDraft(day);
  }
}

/**
 * Add the draft to the calendar as tentative blocks. Idempotent in practice:
 * blocks already on the day are skipped, so running it twice adds nothing.
 */
export async function draftDayFromTemplate(
  userId: string,
  target: Date,
): Promise<{ day: string; created: Array<{ id: string; title: string; startsAt: Date; endsAt: Date }> }> {
  requireCan(userId, "calendar", "write");
  const draft = await getDayDraft(userId, target);
  // A usual block named after a project in Now becomes that project's home
  // slot: linked to it, with its next step in the notes.
  const projects = draft.blocks.length > 0 ? await listBoardProjects(userId) : [];
  const created: Array<{ id: string; title: string; startsAt: Date; endsAt: Date }> = [];
  for (const block of draft.blocks) {
    const project = nowProjectForTitle(block.title, projects);
    const base = "Drafted from your usual day. Move or delete it freely.";
    const item = await createCalendarItem(userId, {
      title: block.title,
      startsAt: block.startsAt,
      endsAt: block.endsAt,
      kind: "block",
      status: "tentative",
      notes: project ? homeSlotNotes(project.nextAction, base) : base,
      ...(project ? { sourceTool: "project", sourceRefId: project.id } : {}),
    });
    created.push({ id: item.id, title: item.title, startsAt: item.startsAt, endsAt: item.endsAt });
  }
  if (created.length > 0) {
    await recordEvent({
      userId,
      tool: "calendar",
      type: DAY_DRAFTED_EVENT,
      refId: draft.day,
      meta: { day: draft.day, blocks: created.length, ids: created.map((item) => item.id) },
    });
  }
  return { day: draft.day, created };
}

export const DAY_DRAFT_UNDONE_EVENT = "calendar.day_draft_undone";

/**
 * Take back the latest draft of a day (the hub's "Added for you today"
 * undo): removes the drafted blocks, except any that already have tracked
 * time linked to them.
 */
export async function undoDayDraft(
  userId: string,
  dayKey: string,
): Promise<{ removed: number; kept: number }> {
  requireCan(userId, "calendar", "write");
  const drafted = await findLatestEvent(userId, DAY_DRAFTED_EVENT, dayKey);
  if (!drafted) throw new Error("Nothing to undo.");
  const undone = await findLatestEvent(userId, DAY_DRAFT_UNDONE_EVENT, dayKey);
  if (undone && undone.at >= drafted.at) throw new Error("Already undone.");
  const meta = (drafted.meta ?? {}) as Record<string, unknown>;
  const ids = Array.isArray(meta.ids)
    ? meta.ids.filter((id): id is string => typeof id === "string")
    : [];
  const existing = (await Promise.all(ids.map((id) => getCalendarItem(userId, id)))).filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );
  const work = await listBlockWork(userId, existing);
  let removed = 0;
  let kept = 0;
  for (const item of existing) {
    const linked = work.get(item.id);
    if (linked && (linked.finishedCount > 0 || linked.running)) {
      kept += 1;
      continue;
    }
    await deleteCalendarItem(userId, item.id);
    removed += 1;
  }
  await recordEvent({
    userId,
    tool: "calendar",
    type: DAY_DRAFT_UNDONE_EVENT,
    refId: dayKey,
    meta: { removed, kept },
  });
  return { removed, kept };
}
