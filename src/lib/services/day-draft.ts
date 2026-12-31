// "Draft tomorrow": your usual day (src/lib/day-template.ts) laid onto a day
// as tentative calendar blocks, sized by learned durations. Composes the
// calendar, durations and events services only — no prisma here.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { openCopyDays, pickCopyDays, planDayCopy, type CopyDay, type CopySample } from "@/lib/copy-day";
import {
  leftOutLine,
  learnDayTemplate,
  planDraftFromTemplate,
  type BusySpan,
  type DayTemplate,
  type DraftBlock,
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
import { restoreTaskStatuses } from "@/lib/services/task-fit";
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
  /** Your last planned days like this one, to copy from (src/lib/copy-day.ts). */
  copyDays: CopyDay[];
  /** On a trip that day, so nothing is drafted. */
  away: boolean;
};

type DraftOptions = {
  /** Leave out blocks that usually start before this. */
  notBefore?: Date;
  /** Skip blocks of the same name already on the day (default true). */
  skipExisting?: boolean;
};

type LoadedDraft = DayDraft & {
  /** What's on the day already, for placing copied blocks around it. */
  onDay: { busy: BusySpan[] };
};

async function loadDraft(userId: string, day: Date, options: DraftOptions): Promise<LoadedDraft> {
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
  const samples: CopySample[] = plannable.map((item) => {
    const planned = plannedWindow(item, baselines.byId.get(item.id));
    return {
      id: item.id,
      key: durationKey(item.title),
      title: item.title,
      startsAt: planned.startsAt,
      endsAt: planned.endsAt,
    };
  });
  const template = learnDayTemplate(samples, day);
  const live = existing.filter((item) => item.status !== "cancelled");
  const onDay = {
    existing: live
      .filter((item) => isPlannableBlock(item))
      .map((item) => ({ key: durationKey(item.title) })),
    // Whatever is on the day already, linked-calendar meetings included.
    busy: live
      .filter((item) => !item.allDay)
      .map((item) => ({ startsAt: item.startsAt, endsAt: item.endsAt })),
  };
  const { blocks, leftOut } = planDraftFromTemplate({
    template,
    target: day,
    ...onDay,
    stats,
    notBefore: options.notBefore,
  });
  // Task blocks stay out (the task is done, or Fit them in places it), and so
  // do events mirrored from the phone's calendars.
  const copyable = new Set(
    plannable
      .filter((item) => item.sourceTool !== "do" && item.sourceTool !== "phone")
      .map((item) => item.id),
  );
  const copyDays = openCopyDays(
    pickCopyDays(
      samples.filter((sample) => copyable.has(sample.id)),
      day,
    ),
    { target: day, existing: onDay.existing, notBefore: options.notBefore },
  );
  return { day: localDayKey(day), template, blocks, leftOut, copyDays, away: false, onDay };
}

function emptyDraft(day: Date, away = false): DayDraft {
  return {
    day: localDayKey(day),
    template: { dayType: "workday", daysSeen: 0, blocks: [] },
    blocks: [],
    leftOut: [],
    copyDays: [],
    away,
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
    if (await isAway(userId, day)) return emptyDraft(day, true);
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

type CreatedBlock = { id: string; title: string; startsAt: Date; endsAt: Date };

/** Write drafted blocks as tentative, with one event so they can be undone. */
async function addDraftBlocks(
  userId: string,
  day: string,
  blocks: DraftBlock[],
  base: string,
): Promise<CreatedBlock[]> {
  // A usual block named after a project in Now becomes that project's home
  // slot: linked to it, with its next step in the notes.
  const projects = blocks.length > 0 ? await listBoardProjects(userId) : [];
  const created: CreatedBlock[] = [];
  for (const block of blocks) {
    const project = nowProjectForTitle(block.title, projects);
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
      refId: day,
      meta: { day: day, blocks: created.length, ids: created.map((item) => item.id) },
    });
  }
  return created;
}

/**
 * Add the draft to the calendar as tentative blocks. Idempotent in practice:
 * blocks already on the day are skipped, so running it twice adds nothing.
 */
export async function draftDayFromTemplate(
  userId: string,
  target: Date,
): Promise<{ day: string; created: CreatedBlock[] }> {
  requireCan(userId, "calendar", "write");
  const draft = await getDayDraft(userId, target);
  const created = await addDraftBlocks(
    userId,
    draft.day,
    draft.blocks,
    "Drafted from your usual day. Move or delete it freely.",
  );
  return { day: draft.day, created };
}

/**
 * Copy picked blocks from one of the offered planned days onto `target` as
 * tentative blocks, at the same times, around whatever is already there.
 */
export async function copyDayPlan(
  userId: string,
  target: Date,
  sourceDay: string,
  ids: string[],
  now: Date = new Date(),
): Promise<{ created: CreatedBlock[]; leftOut: string | null }> {
  requireCan(userId, "calendar", "write");
  const day = startOfLocalDay(target);
  const draft = await loadDraft(userId, day, { notBefore: now });
  const source = draft.copyDays.find((option) => option.day === sourceDay);
  if (!source) throw new Error("That day can't be copied anymore.");
  const { blocks, leftOut } = planDayCopy({
    source,
    picked: new Set(ids),
    target: day,
    busy: draft.onDay.busy,
  });
  const from = source.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const created = await addDraftBlocks(
    userId,
    draft.day,
    blocks,
    `Copied from ${from}. Move or delete it freely.`,
  );
  return { created, leftOut: leftOutLine(leftOut) };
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
  const keptTaskIds = new Set<string>();
  for (const item of existing) {
    const linked = work.get(item.id);
    if (linked && (linked.finishedCount > 0 || linked.running)) {
      kept += 1;
      if (item.sourceTool === "do" && item.sourceRefId) keptTaskIds.add(item.sourceRefId);
      continue;
    }
    await deleteCalendarItem(userId, item.id);
    removed += 1;
  }
  // Task blocks from the day builder: put each task's status back.
  await restoreTaskStatuses(userId, meta.restore, keptTaskIds);
  await recordEvent({
    userId,
    tool: "calendar",
    type: DAY_DRAFT_UNDONE_EVENT,
    refId: dayKey,
    meta: { removed, kept },
  });
  return { removed, kept };
}
