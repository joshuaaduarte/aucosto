// Work tasks stay in working hours (Josh, 2026-12-14: "we should not be
// recommending me to do work tasks during non working hours unless we
// absolutely need to"; 2026-12-20: "the tasks that are for work should only
// be suggested during working hours"). One test for "is this a work task"
// (rules in src/lib/work-tasks.ts), shared by every place that suggests a
// task: Today, the Do widget, Time, Calendar, Fit tasks, the pause screen,
// the app lock's picks and the low-day must-do.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { isWorkingHours } from "@/lib/phone-nudges";
import { localDayKey } from "@/lib/plan-baseline";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { isAway } from "@/lib/services/trips";
import { listSuggestedDoItems, type DoItemSummary } from "@/lib/services/do";
import { listProjectPickerOptions } from "@/lib/services/projects";
import {
  getWorkContextForDoItems,
  getWorkNames,
  getWorkspaceNamesByProjectId,
} from "@/lib/services/work";
import {
  PROJECT_WORK_EVENT,
  makeWorkTaskTest,
  projectMarksFromEvents,
  type WorkTaskLike,
} from "@/lib/work-tasks";
import { makeAreaTest, projectAreasFromEvents, type TaskArea } from "@/lib/task-areas";
import { cantWait } from "@/lib/task-moment";

type TaskLike = WorkTaskLike & { dueOn?: string | null };

/** "Work project" marks set by hand, newest per project. Empty on failure. */
export async function listProjectWorkMarks(userId: string): Promise<Map<string, boolean>> {
  requireCan(userId, "projects", "read");
  try {
    const events = await listEventsOfTypeSince(userId, PROJECT_WORK_EVENT, new Date(0), { limit: 500 });
    return projectMarksFromEvents(events);
  } catch (error) {
    console.error("[work-hours] listProjectWorkMarks failed", error);
    return new Map();
  }
}

/** Areas set by hand on a project, newest per project. Empty on failure. */
export async function listProjectAreas(userId: string): Promise<Map<string, TaskArea>> {
  requireCan(userId, "projects", "read");
  try {
    return projectAreasFromEvents(await listEventsOfTypeSince(userId, PROJECT_WORK_EVENT, new Date(0), { limit: 500 }));
  } catch (error) {
    console.error("[work-hours] listProjectAreas failed", error);
    return new Map();
  }
}

/** Put a project in an area. Work is suggested only in working hours. */
export async function setProjectArea(userId: string, projectId: string, area: TaskArea): Promise<void> {
  await saveProjectMark(userId, projectId, { work: area === "work", area });
}

/** Mark a project as work (suggested only in working hours) or not. */
export async function setProjectWork(userId: string, projectId: string, work: boolean): Promise<void> {
  await saveProjectMark(userId, projectId, work ? { work, area: "work" } : { work });
}

async function saveProjectMark(
  userId: string,
  projectId: string,
  meta: { work: boolean; area?: TaskArea },
): Promise<void> {
  requireCan(userId, "projects", "write");
  const projects = await listProjectPickerOptions(userId);
  if (!projects.some((project) => project.id === projectId)) throw new Error("Project not found.");
  await recordEvent({ userId, tool: "projects", type: PROJECT_WORK_EVENT, refId: projectId, meta });
}

/**
 * Is this task for your job? Reads never throw: with nothing loaded only the
 * task's own bucket, title and notes count.
 */
export async function loadWorkTaskTest(userId: string): Promise<(task: WorkTaskLike) => boolean> {
  const [workTasks, workProjects, names, projects, marks] = await Promise.all([
    getWorkContextForDoItems(userId).catch(() => new Map()),
    getWorkspaceNamesByProjectId(userId).catch(() => new Map()),
    getWorkNames(userId).catch(() => ({ workspaces: [], projects: [] })),
    listProjectPickerOptions(userId).catch(() => []),
    listProjectWorkMarks(userId),
  ]);
  return makeWorkTaskTest({
    workTaskIds: new Set(workTasks.keys()),
    workProjectIds: new Set(workProjects.keys()),
    employerNames: names.workspaces,
    workProjectNames: names.projects,
    projectNames: new Map(projects.map((project) => [project.id, project.name])),
    projectMarks: marks,
  });
}

/** Which area is this task in (rules in src/lib/task-areas.ts)? Never throws. */
export async function loadAreaTest(userId: string): Promise<(task: WorkTaskLike) => TaskArea> {
  const [isWork, projects, projectAreas] = await Promise.all([
    loadWorkTaskTest(userId),
    listProjectPickerOptions(userId).catch(() => []),
    listProjectAreas(userId),
  ]);
  return makeAreaTest({
    isWork,
    projectNames: new Map(projects.map((project) => [project.id, project.name])),
    projectAreas,
  });
}

/** Due on `day` or overdue: needs doing, so working hours don't apply. */
export function isDueBy(task: TaskLike, day: Date): boolean {
  return Boolean(task.dueOn && task.dueOn <= localDayKey(day));
}

/** Outside working hours, can this task be offered? Work tasks only when due today or just past it. */
export function okToSuggest(
  task: TaskLike,
  now: Date,
  isWork: (task: WorkTaskLike) => boolean,
): boolean {
  return isWorkingHours(now) || !isWork(task) || cantWait(task, now);
}

/** Outside working hours (or on a trip), drop work tasks that aren't due today or up to three days late. */
export async function dropAfterHoursWorkTasks<T extends TaskLike>(
  userId: string,
  tasks: T[],
  now: Date,
): Promise<T[]> {
  if (tasks.length === 0) return tasks;
  // On a trip there are no working hours: only what's due.
  const away = await isAway(userId, now);
  if (isWorkingHours(now) && !away) return tasks;
  const isWork = await loadWorkTaskTest(userId);
  return tasks.filter((task) => !isWork(task) || cantWait(task, now));
}

/** The suggested next tasks, minus work tasks out of working hours. */
export async function listSuggestedTasksForNow(
  userId: string,
  options: { limit?: number; now?: Date } = {},
): Promise<DoItemSummary[]> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 5;
  // Ask for extra so dropping work tasks still leaves a full list.
  const tasks = await listSuggestedDoItems(userId, { limit: limit * 3, now });
  return (await dropAfterHoursWorkTasks(userId, tasks, now)).slice(0, limit);
}
