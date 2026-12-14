// Work tasks stay in working hours (Josh, 2026-12-14: "we should not be
// recommending me to do work tasks during non working hours unless we
// absolutely need to"). One test for "is this a work task", shared by the
// pause screen's rule, Fit tasks, Calendar open time and Today's suggestions.

import "server-only";
import { isWorkingHours } from "@/lib/phone-nudges";
import { localDayKey } from "@/lib/plan-baseline";
import {
  getWorkContextForDoItems,
  getWorkspaceNamesByProjectId,
} from "@/lib/services/work";

type TaskLike = {
  id: string;
  projectId?: string | null;
  bucket?: string | null;
  dueOn?: string | null;
};

/**
 * Work = linked to the Work hub, in a work project, or bucketed "work".
 * Reads never throw: without the Work tables only the bucket counts.
 */
export async function loadWorkTaskTest(
  userId: string,
): Promise<(task: TaskLike) => boolean> {
  const [workTasks, workProjects] = await Promise.all([
    getWorkContextForDoItems(userId).catch(() => new Map()),
    getWorkspaceNamesByProjectId(userId).catch(() => new Map()),
  ]);
  return (task) =>
    workTasks.has(task.id) ||
    (task.projectId ? workProjects.has(task.projectId) : false) ||
    task.bucket?.toLowerCase() === "work";
}

/** Due on `day` or overdue: needs doing, so working hours don't apply. */
export function isDueBy(task: TaskLike, day: Date): boolean {
  return Boolean(task.dueOn && task.dueOn <= localDayKey(day));
}

/** Outside working hours, drop work tasks that aren't due today or overdue. */
export async function dropAfterHoursWorkTasks<T extends TaskLike>(
  userId: string,
  tasks: T[],
  now: Date,
): Promise<T[]> {
  if (tasks.length === 0 || isWorkingHours(now)) return tasks;
  const isWork = await loadWorkTaskTest(userId);
  return tasks.filter((task) => !isWork(task) || isDueBy(task, now));
}
