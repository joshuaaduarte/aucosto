// Read paths: list tasks with derived summaries (including scheduled calendar
// minutes), suggestion scoring, and single-item lookup.

import "server-only";

import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import type { DoStatus } from "@/lib/do";
import type { LinkedDoTaskRow, ProjectTaskCounts } from "@/lib/projects";
import { localDayKey } from "@/lib/do-dates";
import { type DoItemSummary, summarize } from "./shared";
import { loadDoDates } from "./dates";
import { memoPerRequest, pendingRequestRead } from "@/lib/request-memo";

function laneRank(lane: string) {
  switch (lane) {
    case "today":
      return 0;
    case "next":
      return 1;
    case "later":
      return 2;
    case "someday":
      return 3;
    case "upcoming":
      return 4;
    default:
      return 99;
  }
}

function statusRank(status: DoStatus) {
  switch (status) {
    case "in_progress":
      return 0;
    case "ready":
      return 1;
    case "scheduled":
      return 2;
    case "waiting":
      return 3;
    case "done":
      return 4;
    default:
      return 99;
  }
}

function scoreSuggestedTask(
  item: DoItemSummary,
  options: { now?: Date; availableMinutes?: number | null } = {},
) {
  const now = options.now ?? new Date();
  const availableMinutes = options.availableMinutes ?? null;
  const estimate = item.estimatedMinutes ?? 30;
  let score = 0;

  switch (item.effectiveLane) {
    case "today":
      score += 40;
      break;
    case "next":
      score += 26;
      break;
    case "later":
      score += 12;
      break;
    case "someday":
      score += 4;
      break;
  }

  switch (item.status) {
    case "in_progress":
      score += 24;
      break;
    case "ready":
      score += 18;
      break;
    case "scheduled":
      score += 10;
      break;
    case "waiting":
      score -= 40;
      break;
    case "done":
      score -= 100;
      break;
  }

  if (item.trackedMinutes > 0) {
    score += Math.min(16, Math.round(item.trackedMinutes / 15) * 2);
  }

  if (item.scheduledMinutes === 0 && item.effectiveLane === "today") {
    score += 10;
  }

  if (availableMinutes !== null) {
    if (estimate <= availableMinutes) {
      score += 18;
      score += Math.max(0, 12 - Math.abs(availableMinutes - estimate));
    } else {
      score -= Math.min(30, (estimate - availableMinutes) * 2);
    }
  }

  const anchor = item.lastWorkedAt ?? item.updatedAt ?? item.createdAt;
  const staleHours = Math.max(
    0,
    Math.round((now.getTime() - anchor.getTime()) / (60 * 60 * 1000)),
  );
  score += Math.min(14, Math.floor(staleHours / 12) * 2);

  return score;
}

async function listDoItemsUncached(
  userId: string,
  options: { includeDone?: boolean; limit?: number } = {},
): Promise<DoItemSummary[]> {
  requireCan(userId, "do", "read");
  // When this page is already reading every task, the open ones are in there.
  if (!options.includeDone && !options.limit) {
    const all = pendingRequestRead<DoItemSummary[]>("listDoItems", [userId, { includeDone: true }]);
    if (all) return (await all).filter((item) => item.status !== "done");
  }
  // The timeEntries projection below selects TimeEntry.calendarEventId (added
  // with the planned-vs-actual calendar link). The column is created via raw
  // SQL rather than prisma migrate, so ensure it exists before querying —
  // otherwise every caller of listDoItems (assistant snapshot, web pages)
  // crashes on databases created before the column was introduced.
  // Task dates live in the event log; fetch them alongside the tasks.
  const datesRead = loadDoDates(userId);
  const items = await prisma.doItem.findMany({
    where: {
      userId,
      ...(options.includeDone ? {} : { status: { not: "done" } }),
    },
    include: {
      project: {
        select: { id: true, name: true },
      },
      habit: {
        select: { id: true, title: true },
      },
      timeEntries: {
        where: { endedAt: { not: null } },
        select: {
          id: true,
          startedAt: true,
          endedAt: true,
          createdAt: true,
          userId: true,
          label: true,
          category: true,
          notes: true,
          doItemId: true,
          habitId: true,
          projectId: true,
          // Added with the planned-vs-actual calendar link (PR #17): keeps
          // the projection assignable to TimeEntry after `prisma generate`.
          calendarEventId: true,
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: options.limit,
  });

  const scheduleMap = new Map<
    string,
    {
      scheduledMinutes: number;
      scheduledCount: number;
    }
  >();
  const doItemIds = items.map((item) => item.id);
  if (doItemIds.length > 0) {
    const calendarItems = await prisma.calendarItem.findMany({
      where: {
        userId,
        sourceTool: "do",
        sourceRefId: { in: doItemIds },
        status: { not: "cancelled" },
      },
      select: {
        sourceRefId: true,
        startsAt: true,
        endsAt: true,
      },
    });

    for (const calendarItem of calendarItems) {
      if (!calendarItem.sourceRefId) continue;
      const current = scheduleMap.get(calendarItem.sourceRefId) ?? {
        scheduledMinutes: 0,
        scheduledCount: 0,
      };
      current.scheduledCount += 1;
      current.scheduledMinutes += Math.max(
        0,
        Math.round(
          (calendarItem.endsAt.getTime() - calendarItem.startsAt.getTime()) / 60000,
        ),
      );
      scheduleMap.set(calendarItem.sourceRefId, current);
    }
  }

  const dates = await datesRead;
  const todayKey = localDayKey(new Date());
  return items
    .map((item) => {
      const schedule = scheduleMap.get(item.id);
      return summarize(
        item,
        schedule?.scheduledMinutes ?? 0,
        schedule?.scheduledCount ?? 0,
        dates.get(item.id),
        todayKey,
      );
    })
    .sort((a, b) => {
      if (a.status !== b.status) {
        return statusRank(a.status) - statusRank(b.status);
      }
      const laneDelta = laneRank(a.effectiveLane) - laneRank(b.effectiveLane);
      if (laneDelta !== 0) return laneDelta;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });
}

export const listDoItems = memoPerRequest("listDoItems", listDoItemsUncached);

export async function listSuggestedDoItems(
  userId: string,
  options: { limit?: number; availableMinutes?: number | null; now?: Date } = {},
): Promise<DoItemSummary[]> {
  const items = await listDoItems(userId, { includeDone: false });
  return items
    .filter(
      (item) =>
        item.status !== "waiting" &&
        item.status !== "done" &&
        item.effectiveLane !== "upcoming",
    )
    .sort((a, b) => {
      const scoreDelta =
        scoreSuggestedTask(b, options) - scoreSuggestedTask(a, options);
      if (scoreDelta !== 0) return scoreDelta;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    })
    .slice(0, options.limit ?? 5);
}

export async function getDoItemSummary(
  userId: string,
  id: string,
): Promise<DoItemSummary | null> {
  const items = await listDoItems(userId, { includeDone: true });
  return items.find((item) => item.id === id) ?? null;
}

/**
 * Do List tasks linked to one project, for the project's task tab. Light on
 * purpose: no time entries or schedule, just what the row shows.
 */
export async function listDoTasksForProject(
  userId: string,
  projectId: string,
): Promise<LinkedDoTaskRow[]> {
  requireCan(userId, "do", "read");
  return prisma.doItem.findMany({
    where: { userId, projectId },
    select: { id: true, title: true, status: true, lane: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
}

/** Every Do List task linked to a project, grouped by project (for next steps). */
export async function listDoTasksByProject(
  userId: string,
): Promise<Map<string, LinkedDoTaskRow[]>> {
  requireCan(userId, "do", "read");
  const rows = await prisma.doItem.findMany({
    where: { userId, projectId: { not: null } },
    select: { id: true, title: true, status: true, lane: true, createdAt: true, projectId: true },
    orderBy: { createdAt: "asc" },
  });
  const map = new Map<string, LinkedDoTaskRow[]>();
  for (const { projectId, ...row } of rows) {
    if (!projectId) continue;
    const list = map.get(projectId) ?? [];
    list.push(row);
    map.set(projectId, list);
  }
  return map;
}

/** Open/done Do List task totals per project (tasks with no project are skipped). */
export async function countDoTasksByProject(
  userId: string,
): Promise<Map<string, ProjectTaskCounts>> {
  requireCan(userId, "do", "read");
  const rows = await prisma.doItem.groupBy({
    by: ["projectId", "status"],
    where: { userId, projectId: { not: null } },
    _count: { _all: true },
  });
  const map = new Map<string, ProjectTaskCounts>();
  for (const row of rows) {
    if (!row.projectId) continue;
    const current = map.get(row.projectId) ?? { open: 0, done: 0 };
    if (row.status === "done") current.done += row._count._all;
    else current.open += row._count._all;
    map.set(row.projectId, current);
  }
  return map;
}

export type DoItemText = {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  completedAt: Date | null;
  projectId: string | null;
};

/** One task's words and whether it's done (people linking reads this). */
export async function getDoItemText(userId: string, id: string): Promise<DoItemText | null> {
  requireCan(userId, "do", "read");
  return prisma.doItem.findFirst({
    where: { userId, id },
    select: { id: true, title: true, notes: true, status: true, completedAt: true, projectId: true },
  });
}

/** Several tasks' words in one read, in the order asked; missing ones are left out. */
export async function listDoItemTexts(userId: string, ids: string[]): Promise<DoItemText[]> {
  requireCan(userId, "do", "read");
  if (ids.length === 0) return [];
  const rows = await prisma.doItem.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true, title: true, notes: true, status: true, completedAt: true, projectId: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Tasks completed since a moment, newest first. */
async function listCompletedDoItemsSinceUncached(userId: string, since: Date): Promise<DoItemText[]> {
  requireCan(userId, "do", "read");
  return prisma.doItem.findMany({
    where: { userId, status: "done", completedAt: { gte: since } },
    select: { id: true, title: true, notes: true, status: true, completedAt: true, projectId: true },
    orderBy: { completedAt: "desc" },
    take: 2000,
  });
}

export const listCompletedDoItemsSince = memoPerRequest("listCompletedDoItemsSince", listCompletedDoItemsSinceUncached);
