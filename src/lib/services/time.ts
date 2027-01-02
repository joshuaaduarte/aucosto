// Service layer for the time tracker.
//
// Server actions, server components, widgets, and (eventually) agent route
// handlers MUST go through this module; they should never touch
// prisma.timeEntry.* directly. The service is where authorization is enforced
// and the natural seam where future agent endpoints will live.

import "server-only";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { recordEvent } from "@/lib/services/events";
import { scheduleTimerSurfaceSync } from "@/lib/services/timer-surfaces";
import { schedulePeopleLink } from "@/lib/services/people-link-schedule";
import type { DeletedEntry } from "@/lib/deleted-rows";
import { scheduleHabitCredit, scheduleHabitRecredit, scheduleHabitUncredit } from "@/lib/services/habit-time-schedule";
import { inferEntryProjectId } from "@/lib/project-link";
import type { DoItem, Habit, TimeEntry } from "@/generated/prisma/client";
import { memoPerRequest } from "@/lib/request-memo";

export type RunningTimeEntry = TimeEntry & {
  doItem: Pick<DoItem, "id" | "title" | "estimatedMinutes" | "actualMinutes"> | null;
  habit: Pick<Habit, "id" | "title" | "goalUnit" | "targetCount"> | null;
};

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Linked task/habit ids come from forms and the assistant API — make sure
 * they belong to this user before writing them onto an entry, so a guessed
 * id can never attach someone else's row.
 */
async function assertOwnedLinks(
  db: PrismaTx | typeof prisma,
  userId: string,
  links: { doItemId?: string | null; habitId?: string | null; projectId?: string | null },
): Promise<void> {
  if (links.projectId) {
    const project = await db.project.findFirst({
      where: { id: links.projectId, userId },
      select: { id: true },
    });
    if (!project) throw new Error("Linked project not found.");
  }
  if (links.doItemId) {
    const doItem = await db.doItem.findFirst({
      where: { id: links.doItemId, userId },
      select: { id: true },
    });
    if (!doItem) throw new Error("Linked task not found.");
  }
  if (links.habitId) {
    const habit = await db.habit.findFirst({
      where: { id: links.habitId, userId },
      select: { id: true },
    });
    if (!habit) throw new Error("Linked habit not found.");
  }
}

/**
 * The project an entry should count toward: explicit, else its task's
 * project, else a category that names an open project (see project-link.ts).
 * Best-effort — a failed lookup leaves the entry unlinked, never blocks it.
 */
async function resolveEntryProject(
  db: PrismaTx | typeof prisma,
  userId: string,
  input: { projectId?: string | null; doItemId?: string | null; category?: string | null },
): Promise<string | null> {
  if (input.projectId) return input.projectId;
  try {
    let taskProjectId: string | null = null;
    if (input.doItemId) {
      const task = await db.doItem.findFirst({
        where: { id: input.doItemId, userId },
        select: { projectId: true },
      });
      taskProjectId = task?.projectId ?? null;
    }
    if (taskProjectId) return taskProjectId;
    if (!input.category?.trim()) return null;
    const projects = await db.project.findMany({
      where: { userId },
      select: { id: true, name: true, status: true },
    });
    return inferEntryProjectId({ category: input.category }, projects);
  } catch (error) {
    console.error("[time] project inference failed", error);
    return null;
  }
}

async function getRunningEntryUncached(
  userId: string,
): Promise<RunningTimeEntry | null> {
  requireCan(userId, "time", "read");
  // The implicit full-field select below includes TimeEntry.calendarEventId,
  // which is created via raw SQL rather than prisma migrate — ensure it
  // exists first (same pattern as listDoItems in do/reads.ts).
  return prisma.timeEntry.findFirst({
    where: { userId, endedAt: null },
    include: {
      doItem: {
        select: {
          id: true,
          title: true,
          estimatedMinutes: true,
          actualMinutes: true,
        },
      },
      habit: {
        select: {
          id: true,
          title: true,
          goalUnit: true,
          targetCount: true,
        },
      },
    },
    orderBy: { startedAt: "desc" },
  });
}

export const getRunningEntry = memoPerRequest("getRunningEntry", getRunningEntryUncached);

/**
 * Every user with a timer running right now (the timer-check cron fans out
 * over these). Infra-style read across users: callers must not show it.
 */
export async function listUserIdsWithRunningTimers(): Promise<string[]> {
  const rows = await prisma.timeEntry.findMany({
    where: { endedAt: null },
    select: { userId: true },
    distinct: ["userId"],
  });
  return rows.map((row) => row.userId);
}

export type RecentTimeEntry = TimeEntry & {
  doItem: Pick<DoItem, "id" | "title"> | null;
  habit: Pick<Habit, "id" | "title"> | null;
};

export async function listRecentEntries(
  userId: string,
  options: { limit?: number } = {},
): Promise<RecentTimeEntry[]> {
  requireCan(userId, "time", "read");
  return prisma.timeEntry.findMany({
    where: { userId, endedAt: { not: null } },
    include: {
      doItem: { select: { id: true, title: true } },
      habit: { select: { id: true, title: true } },
    },
    orderBy: { startedAt: "desc" },
    take: options.limit ?? 30,
  });
}

/**
 * Fetch a single time entry by id (any age), or null when it doesn't exist
 * or belongs to another user. Used by the assistant's edit preview so old
 * entries aren't falsely reported as "not found".
 */
export async function getTimeEntry(
  userId: string,
  id: string,
): Promise<RecentTimeEntry | null> {
  requireCan(userId, "time", "read");
  return prisma.timeEntry.findFirst({
    where: { id, userId },
    include: {
      doItem: { select: { id: true, title: true } },
      habit: { select: { id: true, title: true } },
    },
  });
}

async function listCompletedSinceUncached(
  userId: string,
  since: Date,
): Promise<TimeEntry[]> {
  requireCan(userId, "time", "read");
  return prisma.timeEntry.findMany({
    where: { userId, startedAt: { gte: since }, endedAt: { not: null } },
  });
}

export const listCompletedSince = memoPerRequest("listCompletedSince", listCompletedSinceUncached);

/** Entries overlapping [from, to) — completed and running — for timeline views. */
async function listEntriesBetweenUncached(
  userId: string,
  range: { from: Date; to: Date },
): Promise<TimeEntry[]> {
  requireCan(userId, "time", "read");
  return prisma.timeEntry.findMany({
    where: {
      userId,
      startedAt: { lt: range.to },
      OR: [{ endedAt: null }, { endedAt: { gt: range.from } }],
    },
    orderBy: { startedAt: "asc" },
  });
}

export const listEntriesBetween = memoPerRequest("listEntriesBetween", listEntriesBetweenUncached);

/** Retroactively log a completed entry (untracked-gap backfill). */
export async function createPastEntry(
  userId: string,
  input: {
    label: string;
    category?: string | null;
    doItemId?: string | null;
    habitId?: string | null;
    projectId?: string | null;
    notes?: string | null;
    startedAt: Date;
    endedAt: Date;
  },
): Promise<TimeEntry> {
  requireCan(userId, "time", "write");
  if (
    Number.isNaN(input.startedAt.getTime()) ||
    Number.isNaN(input.endedAt.getTime())
  ) {
    throw new Error("Entry times are invalid.");
  }
  if (input.endedAt <= input.startedAt) {
    throw new Error("End time must be after start time.");
  }
  if (input.endedAt.getTime() - input.startedAt.getTime() > 24 * 60 * 60 * 1000) {
    throw new Error("Backfilled entries are capped at 24 hours.");
  }
  await assertOwnedLinks(prisma, userId, input);
  const projectId = await resolveEntryProject(prisma, userId, input);
  const entry = await prisma.timeEntry.create({
    data: {
      userId,
      label: input.label,
      category: input.category ?? null,
      doItemId: input.doItemId ?? null,
      habitId: input.habitId ?? null,
      projectId,
      notes: input.notes ?? null,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
    },
  });
  await recordEvent({
    userId,
    tool: "time",
    type: "time.logged",
    refId: entry.id,
    meta: { label: entry.label, category: entry.category },
  });
  // People it names get a contact row (after the response; never blocks this).
  schedulePeopleLink(userId, { kind: "time", id: entry.id });
  // A habit it's named after ticks itself.
  scheduleHabitCredit(userId, entry.id);
  return entry;
}

/** A timer begun outside the app's own pages. */
export type TimerSource = "arrival" | "phone_button";

export async function startEntry(
  userId: string,
  input: {
    label: string;
    category?: string | null;
    doItemId?: string | null;
    habitId?: string | null;
    projectId?: string | null;
    // Backdate the running timer (e.g. "I'm still doing it" — the activity
    // actually began at the start of the untracked gap, not now). Defaults to
    // now. Capped at 24h in the past to mirror the backfill ceiling.
    startedAt?: Date;
    /** What started it, when it wasn't a tap in the app: kept on the event. */
    source?: TimerSource;
  },
): Promise<TimeEntry> {
  requireCan(userId, "time", "write");
  const now = new Date();
  const startedAt = input.startedAt ?? now;
  if (Number.isNaN(startedAt.getTime())) {
    throw new Error("Start time is invalid.");
  }
  if (startedAt.getTime() > now.getTime()) {
    throw new Error("Start time cannot be in the future.");
  }
  if (now.getTime() - startedAt.getTime() > 24 * 60 * 60 * 1000) {
    throw new Error("A running timer can't be backdated more than 24 hours.");
  }
  // One transaction, serialized per user with an advisory lock, so two quick
  // taps can't each stop "the" running timer and both create a new one.
  const stoppedIds: string[] = [];
  const entry = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"time:" + userId}))`;
    await assertOwnedLinks(tx, userId, input);
    const projectId = await resolveEntryProject(tx, userId, input);
    // Stop whatever is running. A backdated start ends the previous entry at
    // the new start (not "now") so the two don't overlap — but never before
    // the previous entry's own start.
    const running = await tx.timeEntry.findMany({
      where: { userId, endedAt: null },
      select: { id: true, startedAt: true },
    });
    for (const prev of running) {
      const endedAt = new Date(
        Math.max(prev.startedAt.getTime(), Math.min(startedAt.getTime(), now.getTime())),
      );
      await tx.timeEntry.update({ where: { id: prev.id }, data: { endedAt } });
      stoppedIds.push(prev.id);
    }
    return tx.timeEntry.create({
      data: {
        userId,
        label: input.label,
        category: input.category ?? null,
        doItemId: input.doItemId ?? null,
        habitId: input.habitId ?? null,
        projectId,
        startedAt,
      },
    });
  });
  await recordEvent({
    userId,
    tool: "time",
    type: "time.started",
    refId: entry.id,
    meta: {
      label: entry.label,
      category: entry.category,
      doItemId: entry.doItemId,
      habitId: entry.habitId,
      ...(input.source ? { source: input.source } : {}),
    },
  });
  for (const id of stoppedIds) {
    schedulePeopleLink(userId, { kind: "time", id });
    scheduleHabitCredit(userId, id);
  }
  // iPhone lock screen + widgets (no-op without the app).
  scheduleTimerSurfaceSync(userId);
  return entry;
}

/** Edit a logged entry's label, category, or times (fix tracker mistakes). */
export async function updateEntry(
  userId: string,
  id: string,
  input: {
    label?: string;
    category?: string | null;
    doItemId?: string | null;
    /** null unlinks; undefined keeps it (or infers one from a new category). */
    projectId?: string | null;
    notes?: string | null;
    startedAt?: Date;
    endedAt?: Date;
  },
): Promise<TimeEntry | null> {
  requireCan(userId, "time", "write");
  const existing = await prisma.timeEntry.findFirst({ where: { id, userId } });
  if (!existing) return null;

  const startedAt = input.startedAt ?? existing.startedAt;
  const endedAt = input.endedAt ?? existing.endedAt;
  if (Number.isNaN(startedAt.getTime()) || (endedAt && Number.isNaN(endedAt.getTime()))) {
    throw new Error("Entry times are invalid.");
  }
  if (endedAt && endedAt <= startedAt) {
    throw new Error("End time must be after start time.");
  }
  if (endedAt && endedAt.getTime() - startedAt.getTime() > 24 * 60 * 60 * 1000) {
    throw new Error("Entries are capped at 24 hours.");
  }
  await assertOwnedLinks(prisma, userId, { doItemId: input.doItemId, projectId: input.projectId });
  // A re-categorized or re-linked entry with no project picks one up the same
  // way a new entry does; an explicit projectId (or null) always wins.
  let projectId: string | null | undefined = input.projectId;
  if (
    projectId === undefined &&
    !existing.projectId &&
    (input.category !== undefined || input.doItemId !== undefined)
  ) {
    projectId =
      (await resolveEntryProject(prisma, userId, {
        doItemId: input.doItemId ?? existing.doItemId,
        category: input.category === undefined ? existing.category : input.category,
      })) ?? undefined;
  }

  const entry = await prisma.timeEntry.update({
    where: { id },
    data: {
      label: input.label === undefined ? undefined : input.label,
      category: input.category === undefined ? undefined : input.category,
      doItemId: input.doItemId === undefined ? undefined : input.doItemId,
      projectId,
      notes: input.notes === undefined ? undefined : input.notes,
      startedAt: input.startedAt === undefined ? undefined : input.startedAt,
      endedAt: input.endedAt === undefined ? undefined : input.endedAt,
    },
  });
  await recordEvent({
    userId,
    tool: "time",
    type: "time.updated",
    refId: entry.id,
    meta: { label: entry.label, category: entry.category },
  });
  if (!entry.endedAt || !existing.endedAt) scheduleTimerSurfaceSync(userId);
  // Finished (now or already): link anyone it names. Sources already linked are skipped.
  if (entry.endedAt) {
    schedulePeopleLink(userId, { kind: "time", id: entry.id });
    scheduleHabitCredit(userId, entry.id);
  }
  return entry;
}

// Stop the running timer. `endedAt` backdates the stop ("finished at 2pm but
// forgot to hit stop until 3pm"); omit it for the fast happy path (stop = now),
// which stays a single query. A backdated stop is validated against the running
// entry's start so the entry never ends before it began.
//
// Overnight stops (fell asleep at 11pm, stop it the next morning) are allowed:
// the only floor is the running entry's actual `startedAt`, and a running timer
// can't be backdated more than 24h at start (see `startEntry`), so a same-night
// stop comfortably fits inside that window. We deliberately do NOT cap the stop
// at "24h before now" — a genuinely long-running session (started >24h ago,
// never stopped) must still be stoppable at its true end.
export async function stopRunning(
  userId: string,
  endedAt?: Date,
): Promise<void> {
  requireCan(userId, "time", "write");
  const now = new Date();
  const stoppedAt = endedAt ?? now;
  if (Number.isNaN(stoppedAt.getTime())) {
    throw new Error("Stop time is invalid.");
  }
  // Small tolerance for clock skew; a backdated stop must not land in the future.
  if (stoppedAt.getTime() > now.getTime() + 60_000) {
    throw new Error("Stop time cannot be in the future.");
  }
  if (endedAt) {
    const running = await prisma.timeEntry.findFirst({
      where: { userId, endedAt: null },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    });
    if (running && stoppedAt.getTime() < running.startedAt.getTime()) {
      throw new Error("Stop time can't be before the timer started.");
    }
  }
  const stopping = await prisma.timeEntry.findMany({
    where: { userId, endedAt: null },
    select: { id: true },
  });
  const { count } = await prisma.timeEntry.updateMany({
    where: { userId, endedAt: null },
    data: { endedAt: stoppedAt },
  });
  for (const { id } of stopping) {
    schedulePeopleLink(userId, { kind: "time", id });
    scheduleHabitCredit(userId, id);
  }
  if (count > 0) {
    await recordEvent({
      userId,
      tool: "time",
      type: "time.stopped",
      meta: endedAt ? { count, backdated: true } : { count },
    });
    scheduleTimerSurfaceSync(userId);
  }
}

/**
 * Set a stopped entry running again from its original start. Undoes an
 * automatic stop (the phone thought you had moved on). Refuses when another
 * timer is running, so there is never more than one.
 */
export async function resumeEntry(userId: string, id: string): Promise<TimeEntry | null> {
  requireCan(userId, "time", "write");
  const entry = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"time:" + userId}))`;
    const existing = await tx.timeEntry.findFirst({ where: { id, userId } });
    if (!existing) return null;
    if (!existing.endedAt) return existing;
    const running = await tx.timeEntry.findFirst({ where: { userId, endedAt: null }, select: { id: true } });
    if (running) throw new Error("Another timer is running. Stop it first.");
    return tx.timeEntry.update({ where: { id }, data: { endedAt: null } });
  });
  if (entry && !entry.endedAt) {
    await recordEvent({
      userId,
      tool: "time",
      type: "time.resumed",
      refId: entry.id,
      meta: { label: entry.label, category: entry.category },
    });
    scheduleTimerSurfaceSync(userId);
  }
  return entry;
}

/** Deletes the entry and returns a copy of it, so Undo can bring it back (restoreEntry). */
export async function deleteEntry(userId: string, id: string): Promise<DeletedEntry | null> {
  requireCan(userId, "time", "write");
  const row = await prisma.timeEntry.findFirst({ where: { id, userId } });
  const { count } = await prisma.timeEntry.deleteMany({
    where: { id, userId },
  });
  if (count > 0) {
    await recordEvent({
      userId,
      tool: "time",
      type: "time.deleted",
      refId: id,
    });
    scheduleTimerSurfaceSync(userId);
    scheduleHabitUncredit(userId, id);
  }
  if (count === 0 || !row) return null;
  const { userId: _owner, ...rest } = row;
  return { row: rest };
}

/**
 * Undo a delete: the same entry, under the same id, with its links and the
 * habit tick it gave. A deleted running timer only comes back while nothing
 * else is running, so there is never more than one.
 */
export async function restoreEntry(userId: string, deleted: DeletedEntry): Promise<void> {
  requireCan(userId, "time", "write");
  const { row } = deleted;
  const restored = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"time:" + userId}))`;
    // A second tap finds it already back.
    if (await tx.timeEntry.findFirst({ where: { id: row.id, userId }, select: { id: true } })) return false;
    if (!row.endedAt) {
      const running = await tx.timeEntry.findFirst({ where: { userId, endedAt: null }, select: { id: true } });
      if (running) throw new Error("Another timer is running. Stop it first.");
    }
    const owned = { select: { id: true } } as const;
    const task = row.doItemId ? await tx.doItem.findFirst({ where: { id: row.doItemId, userId }, ...owned }) : null;
    const habit = row.habitId ? await tx.habit.findFirst({ where: { id: row.habitId, userId }, ...owned }) : null;
    const project = row.projectId ? await tx.project.findFirst({ where: { id: row.projectId, userId }, ...owned }) : null;
    const block = row.calendarEventId
      ? await tx.calendarItem.findFirst({ where: { id: row.calendarEventId, userId }, ...owned })
      : null;
    await tx.timeEntry.create({
      data: {
        ...row,
        userId,
        doItemId: task?.id ?? null,
        habitId: habit?.id ?? null,
        projectId: project?.id ?? null,
        calendarEventId: block?.id ?? null,
      },
    });
    return true;
  });
  if (!restored) return;
  await recordEvent({ userId, tool: "time", type: "time.restored", refId: row.id, meta: { label: row.label } });
  scheduleTimerSurfaceSync(userId);
  scheduleHabitRecredit(userId, row.id);
}

/** Count a finished entry toward a habit (its name matched). Only fills an empty link. */
export async function linkEntryToHabit(userId: string, id: string, habitId: string): Promise<void> {
  requireCan(userId, "time", "write");
  await assertOwnedLinks(prisma, userId, { habitId });
  await prisma.timeEntry.updateMany({ where: { id, userId, habitId: null }, data: { habitId } });
}
