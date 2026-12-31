// "Fit my tasks": Today tasks with no time yet get proposed slots in the
// day's open time (pure planner in src/lib/task-fit.ts), and one tap adds
// them as task blocks through the same path as scheduling a task by hand
// (sourceTool "do", sourceRefId = task id, task marked scheduled). Every
// add is one `calendar.tasks_fitted` event so it can be undone in one tap.
// Composes the do, calendar, time, durations and events services only.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { findDurationStat } from "@/lib/learned-durations";
import { isPlannableBlock, localDayKey } from "@/lib/plan-baseline";
import { isWorkBlock, WORK_BUFFER_MINUTES } from "@/lib/plan-load";
import {
  checkFitWindows,
  fitMinutes,
  fitTasksIntoDay,
  orderForFit,
  partTitle,
  tasksToFit,
  type BusyWindow,
  type PlacedTask,
  type UnplacedTask,
} from "@/lib/task-fit";
import {
  createCalendarItem,
  deleteCalendarItem,
  getCalendarItem,
  listCalendarItems,
} from "@/lib/services/calendar";
import { getDoItemSummary, listDoItems, updateDoItem } from "@/lib/services/do";
import { findLatestEvent, recordEvent } from "@/lib/services/events";
import { getRunningEntry, listEntriesBetween } from "@/lib/services/time";
import { listBlockWork } from "@/lib/services/time-calendar";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { isAway } from "@/lib/services/trips";
import { isDueBy, loadWorkTaskTest } from "@/lib/services/work-hours";

export const TASKS_FITTED_EVENT = "calendar.tasks_fitted";
export const TASKS_FIT_UNDONE_EVENT = "calendar.tasks_fit_undone";

function dayBounds(day: Date): { from: Date; to: Date } {
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from, to };
}

export type TaskFitPlan = {
  day: string;
  /** Tasks the planner tried (Today tasks with no block that day, or the ids asked for). */
  candidateCount: number;
  placed: PlacedTask[];
  unplaced: UnplacedTask[];
  /** taskIds that aren't open tasks, or already have a block that day. */
  skipped: Array<{ taskId: string; reason: "not_found" | "not_open" | "already_planned" }>;
};

/**
 * Busy windows for a day: calendar items except cancelled and all-day ones,
 * plus tracked time. A running timer counts up to `now` when `now` is given.
 */
async function loadBusy(
  userId: string,
  day: Date,
  options: { now?: Date } = {},
): Promise<{ busy: BusyWindow[]; plannedTaskIds: Set<string>; blocksOnDay: number }> {
  const range = dayBounds(day);
  const [items, entries, running] = await Promise.all([
    listCalendarItems(userId, range),
    listEntriesBetween(userId, range),
    options.now ? getRunningEntry(userId) : Promise.resolve(null),
  ]);
  const busy: BusyWindow[] = [];
  const plannedTaskIds = new Set<string>();
  // Work runs over, so leave a 15-minute breather after a work block.
  const after = (title: string | null | undefined) =>
    title && isWorkBlock(title) ? { bufferAfterMinutes: WORK_BUFFER_MINUTES } : {};
  let blocksOnDay = 0;
  for (const item of items) {
    if (item.status === "cancelled") continue;
    if (item.sourceTool === "do" && item.sourceRefId) plannedTaskIds.add(item.sourceRefId);
    if (item.allDay) continue;
    // Mirrored calendars (Google, phone) don't count toward your own cap.
    if (isPlannableBlock(item) && item.sourceTool !== "phone") blocksOnDay += 1;
    busy.push({ startsAt: item.startsAt, endsAt: item.endsAt, ...after(item.title) });
  }
  for (const entry of entries) {
    if (entry.endedAt) {
      busy.push({ startsAt: entry.startedAt, endsAt: entry.endedAt, ...after(entry.label) });
    }
  }
  if (running && options.now && running.startedAt < options.now) {
    busy.push({ startsAt: running.startedAt, endsAt: options.now });
  }
  return { busy, plannedTaskIds, blocksOnDay };
}

/**
 * What fitting the Today tasks into `target`'s day would add. With taskIds,
 * those tasks (in that order) instead of the Today lane. Cosmetic read for
 * the UI: an empty plan on failure.
 */
export async function getTaskFitPlan(
  userId: string,
  target: Date,
  now: Date = new Date(),
  options: { taskIds?: string[]; strict?: boolean } = {},
): Promise<TaskFitPlan> {
  requireCan(userId, "calendar", "read");
  const day = dayBounds(target).from;
  const empty: TaskFitPlan = { day: localDayKey(day), candidateCount: 0, placed: [], unplaced: [], skipped: [] };
  try {
    const [tasks, { busy, plannedTaskIds, blocksOnDay }, stats, isWorkTask, away] = await Promise.all([
      listDoItems(userId, { includeDone: Boolean(options.taskIds) }),
      loadBusy(userId, day, { now }),
      getLearnedDurations(userId, now),
      loadWorkTaskTest(userId),
      isAway(userId, day),
    ]);
    // Work tasks wait for working hours unless due on the day or overdue.
    const workHoursOnly = (task: (typeof tasks)[number]) =>
      isWorkTask(task) && !isDueBy(task, day);
    const skipped: TaskFitPlan["skipped"] = [];
    let candidates: typeof tasks;
    if (options.taskIds) {
      const byId = new Map(tasks.map((task) => [task.id, task]));
      candidates = [];
      for (const id of [...new Set(options.taskIds)]) {
        const task = byId.get(id);
        if (!task) skipped.push({ taskId: id, reason: "not_found" });
        else if (task.status === "done" || task.status === "waiting") skipped.push({ taskId: id, reason: "not_open" });
        else if (plannedTaskIds.has(id)) skipped.push({ taskId: id, reason: "already_planned" });
        else candidates.push(task);
      }
    } else {
      // What's due goes first; otherwise the order you keep them in.
      // On a trip, work waits unless it's due.
      candidates = orderForFit(tasksToFit(tasks, plannedTaskIds)).filter(
        (task) => !away || !isWorkTask(task) || isDueBy(task, day),
      );
    }
    const result = fitTasksIntoDay({
      tasks: candidates.map((task) => ({
        id: task.id,
        title: task.title,
        estimatedMinutes: task.estimatedMinutes,
        workHoursOnly: workHoursOnly(task),
        work: isWorkTask(task),
        dueOn: task.dueOn ?? null,
        ...(() => {
          const stat = findDurationStat(stats, task.title);
          return fitMinutes(task.estimatedMinutes, stat?.usualMinutes ?? null, {
            safeMinutes: stat?.safeMinutes ?? null,
            work: isWorkTask(task),
          });
        })(),
      })),
      busy,
      day,
      now,
      blocksOnDay,
    });
    return {
      day: localDayKey(day),
      candidateCount: candidates.length,
      placed: result.placed,
      unplaced: result.unplaced,
      skipped,
    };
  } catch (error) {
    if (options.strict) throw error;
    console.error("[task-fit] plan failed", error);
    return empty;
  }
}

export type FitBlockInput = { taskId: string; startsAt: Date; endsAt: Date };

/**
 * Add proposed task blocks to the calendar. Re-checks the windows against
 * the day as it is now; if anything moved into the way, nothing is written.
 */
export async function addTaskFitBlocks(
  userId: string,
  target: Date,
  blocks: FitBlockInput[],
): Promise<{
  batchId: string;
  day: string;
  created: Array<{ id: string; taskId: string; title: string; startsAt: Date; endsAt: Date }>;
}> {
  requireCan(userId, "calendar", "write");
  const day = dayBounds(target).from;
  const { busy, plannedTaskIds } = await loadBusy(userId, day);
  const problem = checkFitWindows(blocks, busy, day);
  if (problem) throw new Error(problem);
  // A long task comes as several chunks; number them in time order.
  const chunkCount = new Map<string, number>();
  for (const block of blocks) chunkCount.set(block.taskId, (chunkCount.get(block.taskId) ?? 0) + 1);
  if ([...chunkCount.values()].some((count) => count > 3)) {
    throw new Error("A task is in the list too many times.");
  }
  const byId = new Map<string, NonNullable<Awaited<ReturnType<typeof getDoItemSummary>>>>();
  for (const taskId of chunkCount.keys()) {
    const task = await getDoItemSummary(userId, taskId);
    if (!task || task.status === "done") throw new Error("A task in the list isn't open any more.");
    if (plannedTaskIds.has(task.id)) throw new Error(`"${task.title}" already has time that day.`);
    byId.set(taskId, task);
  }
  const order = blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => a.block.startsAt.getTime() - b.block.startsAt.getTime());
  const partOf = new Map<number, { index: number; of: number }>();
  const seen = new Map<string, number>();
  for (const { block, index } of order) {
    const of = chunkCount.get(block.taskId)!;
    if (of < 2) continue;
    const n = (seen.get(block.taskId) ?? 0) + 1;
    seen.set(block.taskId, n);
    partOf.set(index, { index: n, of });
  }
  const tasks = blocks.map((block) => byId.get(block.taskId)!);

  const batchId = `fit_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const created: Array<{ id: string; taskId: string; title: string; startsAt: Date; endsAt: Date }> = [];
  const restore: Array<{ taskId: string; status: string }> = [];
  for (const [index, block] of blocks.entries()) {
    const task = tasks[index]!;
    const item = await createCalendarItem(userId, {
      title: partTitle(task.title, partOf.get(index)),
      startsAt: block.startsAt,
      endsAt: block.endsAt,
      kind: "block",
      status: "confirmed",
      sourceTool: "do",
      sourceRefId: task.id,
    });
    created.push({ id: item.id, taskId: task.id, title: item.title, startsAt: item.startsAt, endsAt: item.endsAt });
    if (task.status !== "scheduled" && !restore.some((entry) => entry.taskId === task.id)) {
      restore.push({ taskId: task.id, status: task.status });
      await updateDoItem(userId, task.id, { status: "scheduled" });
    }
  }
  await recordEvent({
    userId,
    tool: "calendar",
    type: TASKS_FITTED_EVENT,
    refId: batchId,
    meta: {
      day: localDayKey(day),
      blocks: created.length,
      ids: created.map((item) => item.id),
      restore,
    },
  });
  return { batchId, day: localDayKey(day), created };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Put back the task statuses an add changed, except tasks whose block was kept. */
export async function restoreTaskStatuses(
  userId: string,
  restore: unknown,
  keptTaskIds: ReadonlySet<string>,
): Promise<void> {
  const rows = Array.isArray(restore) ? (restore as Array<{ taskId?: unknown; status?: unknown }>) : [];
  for (const row of rows) {
    if (typeof row.taskId !== "string" || typeof row.status !== "string") continue;
    if (keptTaskIds.has(row.taskId)) continue;
    const task = await getDoItemSummary(userId, row.taskId);
    // Only undo our own change: a task finished or moved on since stays put.
    if (task && task.status === "scheduled") {
      await updateDoItem(userId, row.taskId, { status: row.status as typeof task.status });
    }
  }
}

/**
 * Take back one "fit my tasks" add: remove its blocks and put each task's
 * status back. A block that already has tracked time linked to it is kept
 * (so is its task's status), because that time is real.
 */
export async function undoTaskFit(
  userId: string,
  batchId: string,
): Promise<{ removed: number; kept: number }> {
  requireCan(userId, "calendar", "write");
  const [added, undone] = await Promise.all([
    findLatestEvent(userId, TASKS_FITTED_EVENT, batchId),
    findLatestEvent(userId, TASKS_FIT_UNDONE_EVENT, batchId),
  ]);
  if (!added) throw new Error("Nothing to undo.");
  if (undone) throw new Error("Already undone.");
  const meta = (added.meta ?? {}) as Record<string, unknown>;
  const ids = stringArray(meta.ids);

  const existing = (await Promise.all(ids.map((id) => getCalendarItem(userId, id)))).filter(
    (item): item is NonNullable<typeof item> => Boolean(item),
  );
  const work = await listBlockWork(userId, existing);
  let removed = 0;
  let kept = 0;
  const keptTaskIds = new Set<string>();
  for (const item of existing) {
    if ((work.get(item.id)?.finishedCount ?? 0) > 0 || work.get(item.id)?.running) {
      kept += 1;
      if (item.sourceRefId) keptTaskIds.add(item.sourceRefId);
      continue;
    }
    await deleteCalendarItem(userId, item.id);
    removed += 1;
  }
  await restoreTaskStatuses(userId, meta.restore, keptTaskIds);
  await recordEvent({
    userId,
    tool: "calendar",
    type: TASKS_FIT_UNDONE_EVENT,
    refId: batchId,
    meta: { removed, kept },
  });
  return { removed, kept };
}
