// Mutations: create/update/delete tasks, start timers, and the post-session
// reflection flow (which syncs linked habits). Every write records an event
// after the DB write succeeds.

import "server-only";

import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { recordEvent } from "@/lib/services/events";
import { startEntry } from "@/lib/services/time";
import { schedulePeopleLink } from "@/lib/services/people-link-schedule";
import { listHabits, logHabitProgress } from "@/lib/services/habits";
import {
  type DoLane,
  type DoStatus,
  DO_LANES,
  normalizeDoStatus,
  parseMinutes,
} from "@/lib/do";
import type { TimeEntry } from "@/generated/prisma/client";
import { NO_DATES, hasDates, localDayKey, nextRepeatDate, type TaskDates } from "@/lib/do-dates";
import type { DeletedTask } from "@/lib/deleted-rows";
import { findLatestEvent, listEventsForRefs } from "@/lib/services/events";
import { type DoItemSummary, summarize } from "./shared";
import { loadDoDatesFor, mergeDates, setDoItemDates } from "./dates";

const REPEAT_SPAWNED_EVENT = "do.repeat_spawned";

export type SaveDoItemInput = {
  title: string;
  bucket?: string | null;
  projectId?: string | null;
  habitId?: string | null;
  lane?: DoLane;
  status?: DoStatus;
  estimatedMinutes?: number | null;
  actualMinutes?: number | null;
  notes?: string | null;
  /** Local "YYYY-MM-DD" the task shows up in Today; null clears. */
  startOn?: string | null;
  /** Deadline "YYYY-MM-DD"; null clears. */
  dueOn?: string | null;
  /** "every week", "every 3 days"…; null clears. */
  repeat?: string | null;
};

function datesPatch(input: Partial<SaveDoItemInput>) {
  return { startOn: input.startOn, dueOn: input.dueOn, repeat: input.repeat };
}

function touchesDates(input: Partial<SaveDoItemInput>) {
  return input.startOn !== undefined || input.dueOn !== undefined || input.repeat !== undefined;
}

function sanitizeTitle(title: string) {
  return title.trim();
}

function sanitizeOptionalString(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function sanitizeLane(lane: string | null | undefined): DoLane {
  if (lane && DO_LANES.includes(lane as DoLane)) {
    return lane as DoLane;
  }
  return "next";
}

function sanitizeStatus(status: string | null | undefined): DoStatus {
  return normalizeDoStatus(status);
}

export async function createDoItem(
  userId: string,
  input: SaveDoItemInput,
): Promise<DoItemSummary> {
  requireCan(userId, "do", "write");
  const title = sanitizeTitle(input.title);
  if (!title) throw new Error("Task title is required.");
  // Validate dates before writing anything (throws on a bad day or repeat).
  const wantedDates = mergeDates(NO_DATES, datesPatch(input));
  const projectId = input.projectId
    ? (
        await prisma.project.findFirst({
          where: { userId, id: input.projectId },
          select: { id: true },
        })
      )?.id ?? null
    : null;
  const habitId = input.habitId
    ? (
        await prisma.habit.findFirst({
          where: { userId, id: input.habitId, archivedAt: null },
          select: { id: true },
        })
      )?.id ?? null
    : null;

  const item = await prisma.doItem.create({
    data: {
      userId,
      title,
      bucket: sanitizeOptionalString(input.bucket),
      projectId,
      habitId,
      lane: sanitizeLane(input.lane),
      status: sanitizeStatus(input.status),
      notes: input.notes?.trim() || null,
      estimatedMinutes: parseMinutes(input.estimatedMinutes),
      actualMinutes: parseMinutes(input.actualMinutes),
    },
    include: {
      project: { select: { id: true, name: true } },
      habit: { select: { id: true, title: true } },
      timeEntries: true,
    },
  });

  await recordEvent({
    userId,
    tool: "do",
    type: "do.created",
    refId: item.id,
    meta: { title: item.title, lane: item.lane, status: normalizeDoStatus(item.status) },
  });
  if (item.status === "done") schedulePeopleLink(userId, { kind: "task", id: item.id });

  const dates = hasDates(wantedDates)
    ? await setDoItemDates(userId, item.id, wantedDates, { current: NO_DATES, title: item.title })
    : NO_DATES;

  return summarize(item, 0, 0, dates);
}

export async function updateDoItem(
  userId: string,
  id: string,
  input: Partial<SaveDoItemInput>,
): Promise<DoItemSummary | null> {
  requireCan(userId, "do", "write");
  const existing = await prisma.doItem.findFirst({
    where: { userId, id },
    include: {
      project: { select: { id: true, name: true } },
      habit: { select: { id: true, title: true } },
      timeEntries: true,
    },
  });
  if (!existing) return null;

  const currentDates = (await loadDoDatesFor(userId, [id])).get(id) ?? NO_DATES;
  // Validate before the row changes (throws on a bad day or repeat).
  const wantedDates = touchesDates(input) ? mergeDates(currentDates, datesPatch(input)) : currentDates;

  const projectId =
    input.projectId === undefined
      ? undefined
      : input.projectId
        ? (
            await prisma.project.findFirst({
              where: { userId, id: input.projectId },
              select: { id: true },
            })
          )?.id ?? null
        : null;

  const item = await prisma.doItem.update({
    where: { id },
    data: {
      title: input.title === undefined ? undefined : sanitizeTitle(input.title),
      bucket:
        input.bucket === undefined ? undefined : sanitizeOptionalString(input.bucket),
      projectId,
      lane: input.lane === undefined ? undefined : sanitizeLane(input.lane),
      notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
      estimatedMinutes:
        input.estimatedMinutes === undefined
          ? undefined
          : parseMinutes(input.estimatedMinutes),
      actualMinutes:
        input.actualMinutes === undefined
          ? undefined
          : parseMinutes(input.actualMinutes),
      status:
        input.status === undefined ? undefined : sanitizeStatus(input.status),
      completedAt:
        input.status === undefined
          ? undefined
          : input.status === "done"
            ? new Date()
            : null,
      lastWorkedAt:
        input.status === "in_progress" ? new Date() : undefined,
    },
    include: {
      project: { select: { id: true, name: true } },
      habit: { select: { id: true, title: true } },
      timeEntries: {
        where: { endedAt: { not: null } },
      },
    },
  });

  await recordEvent({
    userId,
    tool: "do",
    type: item.status === "done" ? "do.completed" : "do.updated",
    refId: item.id,
    meta: {
      title: item.title,
      lane: item.lane,
      status: normalizeDoStatus(item.status),
    },
  });
  // Completed just now: link anyone it names ("Call Dustin to check in").
  if (item.status === "done" && existing.status !== "done") {
    schedulePeopleLink(userId, { kind: "task", id: item.id });
  }

  const dates = touchesDates(input)
    ? await setDoItemDates(userId, item.id, wantedDates, { current: currentDates, title: item.title })
    : currentDates;

  const wasDone = existing.status === "done";
  const isDone = item.status === "done";
  if (!wasDone && isDone && dates.repeat) {
    await spawnNextRepeat(userId, item, dates);
  } else if (wasDone && !isDone) {
    await removeUntouchedRepeat(userId, item.id);
  }

  const schedule = await prisma.calendarItem.findMany({
    where: {
      userId,
      sourceTool: "do",
      sourceRefId: item.id,
      status: { not: "cancelled" },
    },
    select: {
      startsAt: true,
      endsAt: true,
    },
  });

  const scheduledMinutes = schedule.reduce((total, calendarItem) => {
    return (
      total +
      Math.max(
        0,
        Math.round(
          (calendarItem.endsAt.getTime() - calendarItem.startsAt.getTime()) / 60000,
        ),
      )
    );
  }, 0);

  return summarize(item, scheduledMinutes, schedule.length, dates);
}

/**
 * A repeating task was done: file a fresh copy that waits for its next day
 * (same title, project, habit, bucket, lane, estimate, notes and repeat).
 */
async function spawnNextRepeat(
  userId: string,
  item: {
    id: string;
    title: string;
    projectId: string | null;
    habitId: string | null;
    bucket: string | null;
    lane: string;
    estimatedMinutes: number | null;
    notes: string | null;
  },
  dates: TaskDates,
): Promise<void> {
  const todayKey = localDayKey(new Date());
  const startOn = dates.repeat ? nextRepeatDate(dates.repeat, todayKey) : null;
  if (!startOn) return;
  // A deadline keeps its distance from the "when" (or lands on the new day).
  let dueOn: string | null = null;
  if (dates.dueOn) {
    const offset = dates.startOn
      ? Math.round((Date.parse(dates.dueOn) - Date.parse(dates.startOn)) / 86_400_000)
      : 0;
    const due = new Date(`${startOn}T12:00:00Z`);
    due.setUTCDate(due.getUTCDate() + Math.max(0, offset));
    dueOn = due.toISOString().slice(0, 10);
  }
  const copy = await prisma.doItem.create({
    data: {
      userId,
      title: item.title,
      projectId: item.projectId,
      habitId: item.habitId,
      bucket: item.bucket,
      lane: sanitizeLane(item.lane),
      status: "ready",
      estimatedMinutes: item.estimatedMinutes,
      notes: item.notes,
    },
  });
  await setDoItemDates(
    userId,
    copy.id,
    { startOn, dueOn, repeat: dates.repeat },
    { current: NO_DATES, title: copy.title },
  );
  await recordEvent({
    userId,
    tool: "do",
    type: REPEAT_SPAWNED_EVENT,
    refId: item.id,
    meta: { nextId: copy.id, startOn, title: item.title },
  });
}

/**
 * A repeating task was reopened: take back the copy its completion filed,
 * as long as nobody has touched that copy (otherwise both stay).
 */
async function removeUntouchedRepeat(userId: string, id: string): Promise<void> {
  try {
    const spawned = await findLatestEvent(userId, REPEAT_SPAWNED_EVENT, id);
    const nextId =
      spawned?.meta && typeof spawned.meta === "object" && !Array.isArray(spawned.meta)
        ? (spawned.meta as Record<string, unknown>).nextId
        : null;
    if (typeof nextId !== "string") return;
    const copy = await prisma.doItem.findFirst({
      where: { userId, id: nextId },
      include: { timeEntries: { select: { id: true }, take: 1 } },
    });
    if (!copy) return;
    const untouched =
      copy.status === "ready" &&
      copy.lastWorkedAt === null &&
      copy.timeEntries.length === 0 &&
      copy.updatedAt.getTime() - copy.createdAt.getTime() < 5_000;
    if (!untouched) return;
    const dateEvents = await listEventsForRefs(userId, "do.dates_set", [nextId]);
    if (dateEvents.length > 1) return;
    const scheduled = await prisma.calendarItem.count({
      where: { userId, sourceTool: "do", sourceRefId: nextId },
    });
    if (scheduled > 0) return;
    await prisma.doItem.deleteMany({ where: { userId, id: nextId } });
    await recordEvent({
      userId,
      tool: "do",
      type: "do.repeat_withdrawn",
      refId: id,
      meta: { nextId, title: copy.title },
    });
  } catch (error) {
    // Reopening must still work; a leftover copy is visible and deletable.
    console.error("[do] could not take back the repeat copy", error);
  }
}

/**
 * Move many tasks between lanes in one go (the stale-task sink and its
 * undo). Only rows still in the `from` lane move, so a task the person
 * already moved is left alone. Returns the ids that moved. The caller
 * records one event for the batch.
 */
export async function moveDoItemLanes(
  userId: string,
  moves: Array<{ id: string; from: DoLane; to: DoLane }>,
): Promise<string[]> {
  requireCan(userId, "do", "write");
  const moved: string[] = [];
  const groups = new Map<string, { from: DoLane; to: DoLane; ids: string[] }>();
  for (const move of moves) {
    const key = `${move.from}>${move.to}`;
    const group = groups.get(key) ?? { from: move.from, to: move.to, ids: [] };
    group.ids.push(move.id);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const rows = await prisma.doItem.findMany({
      where: { userId, id: { in: group.ids }, lane: group.from, status: { not: "done" } },
      select: { id: true },
    });
    if (rows.length === 0) continue;
    const ids = rows.map((row) => row.id);
    await prisma.doItem.updateMany({
      where: { userId, id: { in: ids }, lane: group.from },
      data: { lane: group.to },
    });
    moved.push(...ids);
  }
  return moved;
}

/** Deletes the task and returns a copy of it, so Undo can bring it back (restoreDoItem). */
export async function deleteDoItem(userId: string, id: string): Promise<DeletedTask | null> {
  requireCan(userId, "do", "write");
  const row = await prisma.doItem.findFirst({
    where: { userId, id },
    include: { timeEntries: { select: { id: true } } },
  });
  const { count } = await prisma.doItem.deleteMany({
    where: { userId, id },
  });
  if (count > 0) {
    await recordEvent({
      userId,
      tool: "do",
      type: "do.deleted",
      refId: id,
    });
  }
  if (count === 0 || !row) return null;
  const { timeEntries, userId: _owner, updatedAt: _updatedAt, ...rest } = row;
  return { row: rest, timeEntryIds: timeEntries.map((entry) => entry.id) };
}

/** Undo a delete: the same task, under the same id, with its tracked time linked again. */
export async function restoreDoItem(userId: string, deleted: DeletedTask): Promise<void> {
  requireCan(userId, "do", "write");
  const { row, timeEntryIds } = deleted;
  // A second tap finds it already back.
  if (await prisma.doItem.findFirst({ where: { id: row.id, userId }, select: { id: true } })) return;
  const [project, habit] = await Promise.all([
    row.projectId
      ? prisma.project.findFirst({ where: { id: row.projectId, userId }, select: { id: true } })
      : null,
    row.habitId
      ? prisma.habit.findFirst({ where: { id: row.habitId, userId }, select: { id: true } })
      : null,
  ]);
  await prisma.$transaction([
    prisma.doItem.create({
      data: { ...row, userId, projectId: project?.id ?? null, habitId: habit?.id ?? null },
    }),
    prisma.timeEntry.updateMany({
      where: { userId, id: { in: timeEntryIds }, doItemId: null },
      data: { doItemId: row.id },
    }),
  ]);
  await recordEvent({ userId, tool: "do", type: "do.restored", refId: row.id, meta: { title: row.title } });
}

/** Bulk-delete every task linked to a project (used by project deletion). */
export async function deleteDoItemsByProject(
  userId: string,
  projectId: string,
): Promise<number> {
  requireCan(userId, "do", "write");
  const { count } = await prisma.doItem.deleteMany({
    where: { userId, projectId },
  });
  if (count > 0) {
    await recordEvent({
      userId,
      tool: "do",
      type: "do.bulk_deleted",
      refId: projectId,
      meta: { count },
    });
  }
  return count;
}

export async function startTimerForDoItem(
  userId: string,
  id: string,
): Promise<TimeEntry | null> {
  requireCan(userId, "do", "write");
  const item = await prisma.doItem.findFirst({
    where: { userId, id, status: { not: "done" } },
  });
  if (!item) return null;

  const entry = await startEntry(userId, {
    label: item.title,
    category: "do",
    doItemId: item.id,
    habitId: item.habitId,
  });

  await prisma.doItem.update({
    where: { id: item.id },
    data: {
      lane: item.lane === "someday" ? "next" : item.lane,
      status: "in_progress",
      lastWorkedAt: new Date(),
    },
  });

  await recordEvent({
    userId,
    tool: "do",
    type: "do.timer_started",
    refId: item.id,
    meta: { title: item.title },
  });

  return entry;
}

async function syncLinkedHabitIfNeeded(userId: string, item: DoItemSummary | null) {
  if (!item?.habitId) return;

  const habits = await listHabits(userId, { includeArchived: true });
  const habit = habits.find((candidate) => candidate.id === item.habitId && !candidate.archivedAt);
  if (!habit) return;
  const progress = habit.cadence === "weekly" ? habit.progressThisWeek : habit.progressToday;
  if (progress >= habit.targetCount) return;

  const remaining = Math.max(1, habit.targetCount - progress);
  await logHabitProgress(userId, habit.id, {
    quantity: remaining,
    notes: `Completed from linked Do item "${item.title}".`,
    mode: "full",
  });
}

export async function reflectOnDoItemSession(
  userId: string,
  id: string,
  input: {
    outcome: "done" | "continue" | "waiting";
    actualMinutes?: number | null;
    remainingMinutes?: number | null;
    notes?: string | null;
  },
): Promise<DoItemSummary | null> {
  requireCan(userId, "do", "write");
  const item = await prisma.doItem.findFirst({
    where: { userId, id },
  });
  if (!item) return null;

  const status: DoStatus =
    input.outcome === "done"
      ? "done"
      : input.outcome === "waiting"
        ? "waiting"
        : "ready";

  const updated = await updateDoItem(userId, id, {
    status,
    actualMinutes: input.actualMinutes,
    estimatedMinutes:
      input.remainingMinutes === undefined
        ? undefined
        : input.outcome === "done"
          ? item.estimatedMinutes
          : input.remainingMinutes,
    notes:
      input.notes === undefined
        ? undefined
        : [item.notes?.trim(), input.notes?.trim()].filter(Boolean).join("\n"),
  });

  await recordEvent({
    userId,
    tool: "do",
    type: "do.reflected",
    refId: id,
    meta: {
      outcome: input.outcome,
      actualMinutes: parseMinutes(input.actualMinutes),
      remainingMinutes: parseMinutes(input.remainingMinutes),
    },
  });

  if (input.outcome === "done") {
    await syncLinkedHabitIfNeeded(userId, updated);
  }

  return updated;
}
