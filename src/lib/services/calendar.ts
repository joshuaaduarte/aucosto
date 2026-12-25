import "server-only";

import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { schedulePeopleLink } from "@/lib/services/people-link-schedule";
import {
  findLatestEvent,
  listEventsForRefs,
  listEventsOfTypeSince,
  recordEvent,
} from "@/lib/services/events";
import {
  DAY_LOCKED_EVENT,
  PLAN_BASELINE_EVENT,
  baselineMeta,
  collapseBaselines,
  isPlanLocked,
  isPlannableBlock,
  localDayKey,
  windowChanged,
  type PlanBaseline,
} from "@/lib/plan-baseline";
import type { CalendarItem } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import {
  expandRecurrence,
  normalizeRecurrenceRule,
  type RecurrenceRule,
} from "@/lib/recurrence";
import type { DeletedBlock } from "@/lib/deleted-rows";
import { dropFeedTwins } from "@/lib/calendar-twins";
import { memoPerRequest } from "@/lib/request-memo";

export type CalendarRange = { from: Date; to: Date };

/** Feed-mirrored events (sourceTool "feed") can't be edited here. */
export const FEED_READ_ONLY_MESSAGE =
  "This event comes from a linked calendar. Change it there and it updates here.";

export type CreateCalendarItemInput = {
  title: string;
  startsAt: Date;
  endsAt: Date;
  notes?: string | null;
  location?: string | null;
  kind?: string;
  status?: string;
  allDay?: boolean;
  /** TimeCategory id, or null to clear. `undefined` leaves it untouched. */
  categoryId?: string | null;
  sourceTool?: string | null;
  sourceRefId?: string | null;
  externalId?: string | null;
  recurrenceRule?: RecurrenceRule | null;
};

export type CalendarOccurrence = CalendarItem & {
  recurrenceRule: Prisma.JsonValue | null;
  recurrenceParentId: string | null;
  recurrenceOriginalStart: Date | null;
};

const VIRTUAL_ID_SEPARATOR = "::";

export function virtualCalendarItemId(parentId: string, originalStart: Date) {
  return `${parentId}${VIRTUAL_ID_SEPARATOR}${originalStart.toISOString()}`;
}

/**
 * The canonical CalendarItem id for an occurrence id: recurring occurrences
 * (virtual ids) resolve to their parent row; plain ids pass through.
 */
export function backingCalendarItemId(id: string): string {
  return parseVirtualCalendarItemId(id)?.parentId ?? id;
}

function parseVirtualCalendarItemId(id: string) {
  const [parentId, originalStartIso] = id.split(VIRTUAL_ID_SEPARATOR);
  if (!parentId || !originalStartIso) return null;
  const originalStart = new Date(originalStartIso);
  if (Number.isNaN(originalStart.getTime())) return null;
  return { parentId, originalStart };
}

// ── Category column (raw SQL, like TimeCategory itself) ────────────────────
// `CalendarItem.categoryId` is added out-of-band: the generated Prisma client
// predates it, so the typed `prisma.calendarItem.*` calls neither select nor
// write it. All categoryId access goes through $queryRaw / $executeRaw here,
// mirroring the reflect/rhythms/time-categories pattern. Once `prisma generate`
// has run with the current schema, this can be folded into the typed client.

/**
 * Map of calendar item id → categoryId for the given ids. Reads through raw SQL
 * (the typed client can't see the column). Degrades to an empty map if the
 * column/table isn't there yet, so the timeline still renders uncategorized.
 */
export async function getCalendarItemCategoryIds(
  userId: string,
  ids: string[],
): Promise<Map<string, string | null>> {
  requireCan(userId, "calendar", "read");
  const result = new Map<string, string | null>();
  if (ids.length === 0) return result;
  const backingIds = ids.map((id) => parseVirtualCalendarItemId(id)?.parentId ?? id);
  try {
    const rows = await prisma.$queryRaw<Array<{ id: string; categoryId: string | null }>>(
      Prisma.sql`
        SELECT "id", "categoryId"
        FROM "CalendarItem"
        WHERE "userId" = ${userId} AND "id" IN (${Prisma.join(backingIds)})
      `,
    );
    const byBackingId = new Map(rows.map((row) => [row.id, row.categoryId]));
    for (const id of ids) {
      const backingId = parseVirtualCalendarItemId(id)?.parentId ?? id;
      result.set(id, byBackingId.get(backingId) ?? null);
    }
  } catch (error) {
    console.error("[calendar] getCalendarItemCategoryIds failed", error);
  }
  return result;
}

/**
 * Persist a calendar item's categoryId (raw SQL). `null` clears it. Caller is
 * responsible for ownership scoping — we still filter by userId defensively.
 */
async function writeCalendarItemCategory(
  userId: string,
  id: string,
  categoryId: string | null,
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "CalendarItem" SET "categoryId" = ${categoryId}
    WHERE "id" = ${id} AND "userId" = ${userId}
  `);
}

function sanitizeTitle(title: string) {
  return title.trim();
}

function validateWindow(startsAt: Date, endsAt: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error("Calendar times are invalid.");
  }
  if (endsAt <= startsAt) {
    throw new Error("End time must be after start time.");
  }
}

function isMissingCalendarTableError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2021"
  );
}

async function listCalendarItemsUncached(
  userId: string,
  range: CalendarRange,
): Promise<CalendarOccurrence[]> {
  requireCan(userId, "calendar", "read");
  try {
    // A block that runs over midnight can start before the range it shows in.
    const originalFrom = new Date(range.from);
    originalFrom.setDate(originalFrom.getDate() - 7);
    // The reads are independent: one round trip instead of three.
    const [directItems, recurringParents, exceptions] = await Promise.all([
      prisma.calendarItem.findMany({
        where: {
          userId,
          startsAt: { lt: range.to },
          endsAt: { gt: range.from },
          status: { not: "cancelled" },
          OR: [{ recurrenceRule: { equals: Prisma.DbNull } }, { recurrenceParentId: { not: null } }],
        },
        orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.calendarItem.findMany({
        where: {
          userId,
          startsAt: { lt: range.to },
          recurrenceRule: { not: Prisma.DbNull },
          recurrenceParentId: null,
          status: { not: "cancelled" },
        },
        orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
      }),
      // Days of a repeating block that were deleted (a "cancelled" copy) or
      // changed by hand, wherever they were moved to: the repeat skips them.
      prisma.calendarItem.findMany({
        where: {
          userId,
          recurrenceParentId: { not: null },
          recurrenceOriginalStart: { gte: originalFrom, lt: range.to },
        },
        select: { recurrenceParentId: true, recurrenceOriginalStart: true },
      }),
    ]);
    const exceptionKeys = new Set(
      exceptions.map((item) => `${item.recurrenceParentId}:${item.recurrenceOriginalStart!.toISOString()}`),
    );
    const generated = recurringParents.flatMap((parent) => {
      const rule = normalizeRecurrenceRule(parent.recurrenceRule as RecurrenceRule | null);
      if (!rule) return [];
      return expandRecurrence(parent.startsAt, parent.endsAt, rule, range)
        .filter((occurrence) => {
          const key = `${parent.id}:${occurrence.originalStart.toISOString()}`;
          return !exceptionKeys.has(key);
        })
        .map((occurrence) => ({
          ...parent,
          id: virtualCalendarItemId(parent.id, occurrence.originalStart),
          startsAt: occurrence.startsAt,
          endsAt: occurrence.endsAt,
          recurrenceParentId: parent.id,
          recurrenceOriginalStart: occurrence.originalStart,
        }));
    });
    return dropFeedTwins(
      [...directItems, ...generated]
        .filter((item) => item.status !== "cancelled")
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime()),
    );
  } catch (error) {
    if (isMissingCalendarTableError(error)) {
      return [];
    }
    throw error;
  }
}

export const listCalendarItems = memoPerRequest("listCalendarItems", listCalendarItemsUncached);

export async function listUpcomingCalendarItems(
  userId: string,
  options: { from?: Date; limit?: number } = {},
): Promise<CalendarOccurrence[]> {
  requireCan(userId, "calendar", "read");
  const from = options.from ?? new Date();
  const to = new Date(from);
  to.setDate(to.getDate() + 90);
  return (await listCalendarItems(userId, { from, to })).slice(0, options.limit ?? 10);
}

/** Fetch a single calendar item by id. A virtual occurrence id resolves to its parent. */
export async function getCalendarItem(
  userId: string,
  id: string,
): Promise<CalendarItem | null> {
  requireCan(userId, "calendar", "read");
  const backingId = parseVirtualCalendarItemId(id)?.parentId ?? id;
  try {
    return await prisma.calendarItem.findFirst({
      where: { id: backingId, userId },
    });
  } catch (error) {
    if (isMissingCalendarTableError(error)) return null;
    throw error;
  }
}

export async function createCalendarItem(
  userId: string,
  input: CreateCalendarItemInput,
): Promise<CalendarItem> {
  requireCan(userId, "calendar", "write");
  const title = sanitizeTitle(input.title);
  if (!title) {
    throw new Error("Title is required.");
  }
  validateWindow(input.startsAt, input.endsAt);

  let item: CalendarItem;
  try {
    item = await prisma.calendarItem.create({
      data: {
        userId,
        title,
        kind: input.kind ?? "block",
        status: input.status ?? "confirmed",
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        allDay: input.allDay ?? false,
        notes: input.notes?.trim() || null,
        location: input.location?.trim() || null,
        sourceTool: input.sourceTool ?? null,
        sourceRefId: input.sourceRefId ?? null,
        externalId: input.externalId ?? null,
        recurrenceRule: input.recurrenceRule
          ? (normalizeRecurrenceRule(input.recurrenceRule) as Prisma.InputJsonValue)
          : Prisma.DbNull,
      },
    });
  } catch (error) {
    if (isMissingCalendarTableError(error)) {
      throw new Error("Calendar is deployed before its database table. Try again in a moment.");
    }
    throw error;
  }

  // categoryId lives outside the generated client — set it via raw SQL after
  // the typed create. Only when explicitly provided (undefined = leave unset).
  if (input.categoryId !== undefined) {
    await writeCalendarItemCategory(userId, item.id, input.categoryId || null);
  }

  await recordEvent({
    userId,
    tool: "calendar",
    type: "calendar.created",
    refId: item.id,
    meta: { title: item.title, kind: item.kind },
  });

  return item;
}

/**
 * Keep a locked block's original window before it moves or is deleted (see
 * src/lib/plan-baseline.ts). Best effort: a failure here is logged and never
 * blocks the edit itself.
 */
async function keepOriginalPlan(
  userId: string,
  item: {
    id: string;
    title: string;
    startsAt: Date;
    endsAt: Date;
    allDay: boolean;
    sourceTool: string | null;
  },
  removed = false,
): Promise<void> {
  try {
    if (!isPlannableBlock(item)) return;
    const prior = await findLatestEvent(userId, PLAN_BASELINE_EVENT, item.id);
    // The original is kept once; only a later removal adds to it.
    if (prior && !removed) return;
    if (!prior) {
      const dayLocked = Boolean(
        await findLatestEvent(userId, DAY_LOCKED_EVENT, localDayKey(item.startsAt)),
      );
      if (!isPlanLocked({ startsAt: item.startsAt, now: new Date(), dayLocked })) return;
    }
    await recordEvent({
      userId,
      tool: "calendar",
      type: PLAN_BASELINE_EVENT,
      refId: item.id,
      meta: baselineMeta(item, removed),
    });
  } catch (error) {
    console.error("[calendar] keeping the original plan failed", error);
  }
}

/**
 * Kept originals for blocks that moved after they locked, keyed by block id,
 * plus locked blocks on this day that were deleted since. Cosmetic read:
 * returns empty on failure.
 */
export async function listPlanBaselines(
  userId: string,
  itemIds: string[],
  range?: CalendarRange,
): Promise<{ byId: Map<string, PlanBaseline>; removed: PlanBaseline[] }> {
  requireCan(userId, "calendar", "read");
  try {
    const [forItems, recent] = await Promise.all([
      listEventsForRefs(userId, PLAN_BASELINE_EVENT, itemIds),
      range
        ? listEventsOfTypeSince(
            userId,
            PLAN_BASELINE_EVENT,
            new Date(range.from.getTime() - 24 * 60 * 60 * 1000),
            { limit: 500 },
          )
        : Promise.resolve([]),
    ]);
    const byId = collapseBaselines(forItems);
    const present = new Set(itemIds);
    const removed = range
      ? [...collapseBaselines(recent).values()].filter(
          (baseline) =>
            baseline.removed &&
            !present.has(baseline.itemId) &&
            baseline.startsAt >= range.from &&
            baseline.startsAt < range.to,
        )
      : [];
    return { byId, removed };
  } catch (error) {
    console.error("[calendar] listPlanBaselines failed", error);
    return { byId: new Map(), removed: [] };
  }
}

/**
 * Lock a day's plan (the morning "go"): from now on, moving any block on that
 * day keeps its original window for planned vs actual.
 */
export async function lockDayPlan(userId: string, day: Date): Promise<string> {
  requireCan(userId, "calendar", "write");
  const key = localDayKey(day);
  const existing = await findLatestEvent(userId, DAY_LOCKED_EVENT, key);
  if (!existing) {
    await recordEvent({ userId, tool: "calendar", type: DAY_LOCKED_EVENT, refId: key });
  }
  return key;
}

export async function updateCalendarItem(
  userId: string,
  id: string,
  input: Partial<CreateCalendarItemInput> & { status?: string },
): Promise<CalendarItem | null> {
  requireCan(userId, "calendar", "write");
  const virtual = parseVirtualCalendarItemId(id);
  if (virtual) {
    const parent = await prisma.calendarItem.findFirst({
      where: { id: virtual.parentId, userId },
    });
    if (!parent) return null;
    const durationMs = parent.endsAt.getTime() - parent.startsAt.getTime();
    const startsAt = input.startsAt ?? virtual.originalStart;
    const endsAt = input.endsAt ?? new Date(startsAt.getTime() + durationMs);
    validateWindow(startsAt, endsAt);
    return createCalendarItem(userId, {
      title: input.title ?? parent.title,
      startsAt,
      endsAt,
      notes: input.notes === undefined ? parent.notes : input.notes,
      location: input.location === undefined ? parent.location : input.location,
      kind: input.kind ?? parent.kind,
      status: input.status ?? parent.status,
      allDay: input.allDay ?? parent.allDay,
      categoryId: input.categoryId,
      sourceTool: parent.sourceTool,
      sourceRefId: parent.sourceRefId,
      recurrenceRule: null,
      externalId: null,
    }).then(async (exception) => {
      await prisma.calendarItem.update({
        where: { id: exception.id },
        data: {
          recurrenceParentId: parent.id,
          recurrenceOriginalStart: virtual.originalStart,
        },
      });
      const original = {
        startsAt: virtual.originalStart,
        endsAt: new Date(virtual.originalStart.getTime() + durationMs),
      };
      if (windowChanged(original, { startsAt, endsAt })) {
        await keepOriginalPlan(userId, {
          id: exception.id,
          title: parent.title,
          ...original,
          allDay: parent.allDay,
          sourceTool: parent.sourceTool,
        });
      }
      return prisma.calendarItem.findUnique({ where: { id: exception.id } });
    });
  }

  let existing: CalendarItem | null;
  try {
    existing = await prisma.calendarItem.findFirst({ where: { id, userId } });
  } catch (error) {
    if (isMissingCalendarTableError(error)) {
      return null;
    }
    throw error;
  }
  if (!existing) return null;

  if (existing.sourceTool === "feed") {
    // Mirrored from an outside calendar: the next sync would undo any edit.
    // Only the category (stored out-of-band, never touched by sync) can change.
    const onlyCategory = Object.entries(input).every(
      ([key, value]) => key === "categoryId" || value === undefined,
    );
    if (!onlyCategory) {
      throw new Error(FEED_READ_ONLY_MESSAGE);
    }
    if (input.categoryId !== undefined) {
      await writeCalendarItemCategory(userId, existing.id, input.categoryId || null);
    }
    return existing;
  }

  const startsAt = input.startsAt ?? existing.startsAt;
  const endsAt = input.endsAt ?? existing.endsAt;
  validateWindow(startsAt, endsAt);
  if (windowChanged(existing, { startsAt, endsAt })) {
    await keepOriginalPlan(userId, existing);
  }

  let item: CalendarItem;
  try {
    item = await prisma.calendarItem.update({
      where: { id },
      data: {
        title: input.title ? sanitizeTitle(input.title) : undefined,
        startsAt,
        endsAt,
        notes: input.notes === undefined ? undefined : input.notes?.trim() || null,
        location:
          input.location === undefined ? undefined : input.location?.trim() || null,
        kind: input.kind ?? undefined,
        status: input.status ?? undefined,
        allDay: input.allDay ?? undefined,
        recurrenceRule:
          input.recurrenceRule === undefined
            ? undefined
            : input.recurrenceRule
              ? (normalizeRecurrenceRule(input.recurrenceRule) as Prisma.InputJsonValue)
              : Prisma.DbNull,
      },
    });
  } catch (error) {
    if (isMissingCalendarTableError(error)) {
      return null;
    }
    throw error;
  }

  // categoryId is stored out-of-band (raw SQL) — apply it when provided.
  if (input.categoryId !== undefined) {
    await writeCalendarItemCategory(userId, item.id, input.categoryId || null);
  }

  await recordEvent({
    userId,
    tool: "calendar",
    type: item.status === "done" ? "calendar.completed" : "calendar.updated",
    refId: item.id,
    meta: { title: item.title, status: item.status },
  });
  // Marked done: it happened, so link anyone it names.
  if (item.status === "done" && existing.status !== "done") {
    schedulePeopleLink(userId, { kind: "block", id: item.id });
  }

  return item;
}

/** Deletes the block and returns what Undo needs to bring it back (restoreCalendarItem). */
export async function deleteCalendarItem(userId: string, id: string): Promise<DeletedBlock | null> {
  requireCan(userId, "calendar", "write");
  const virtual = parseVirtualCalendarItemId(id);
  if (virtual) {
    const parent = await prisma.calendarItem.findFirst({
      where: { id: virtual.parentId, userId },
    });
    if (!parent) return null;
    const cancelled = await prisma.calendarItem.create({
      data: {
        userId,
        title: parent.title,
        kind: parent.kind,
        status: "cancelled",
        startsAt: virtual.originalStart,
        endsAt: new Date(
          virtual.originalStart.getTime() +
            (parent.endsAt.getTime() - parent.startsAt.getTime()),
        ),
        allDay: parent.allDay,
        notes: parent.notes,
        location: parent.location,
        sourceTool: parent.sourceTool,
        sourceRefId: parent.sourceRefId,
        recurrenceParentId: parent.id,
        recurrenceOriginalStart: virtual.originalStart,
      },
    });
    await recordEvent({
      userId,
      tool: "calendar",
      type: "calendar.deleted",
      refId: id,
    });
    return { kind: "occurrence", cancelledId: cancelled.id };
  }
  const target = await prisma.calendarItem.findFirst({ where: { id, userId } }).catch(() => null);
  if (target?.sourceTool === "feed") {
    throw new Error(FEED_READ_ONLY_MESSAGE);
  }
  if (target) {
    await keepOriginalPlan(userId, target, true);
  }
  const linked = target
    ? await prisma.timeEntry.findMany({ where: { userId, calendarEventId: id }, select: { id: true } })
    : [];
  let count = 0;
  try {
    ({ count } = await prisma.calendarItem.deleteMany({
      where: { id, userId },
    }));
  } catch (error) {
    if (isMissingCalendarTableError(error)) {
      return null;
    }
    throw error;
  }
  if (count > 0) {
    await recordEvent({
      userId,
      tool: "calendar",
      type: "calendar.deleted",
      refId: id,
    });
  }
  if (count === 0 || !target) return null;
  const { userId: _owner, updatedAt: _updatedAt, ...row } = target;
  return { kind: "block", row: { ...row, recurrenceRule: row.recurrenceRule as RecurrenceRule | null }, timeEntryIds: linked.map((entry) => entry.id) };
}

/**
 * Undo a delete: the same block, under the same id, so the days of a
 * repeating one that were changed by hand find their series again.
 */
export async function restoreCalendarItem(userId: string, deleted: DeletedBlock): Promise<void> {
  requireCan(userId, "calendar", "write");
  if (deleted.kind === "occurrence") {
    const { count } = await prisma.calendarItem.deleteMany({
      where: { id: deleted.cancelledId, userId, status: "cancelled", recurrenceParentId: { not: null } },
    });
    if (count > 0) {
      await recordEvent({ userId, tool: "calendar", type: "calendar.restored", refId: deleted.cancelledId });
    }
    return;
  }
  const { row, timeEntryIds } = deleted;
  const rule = normalizeRecurrenceRule(row.recurrenceRule);
  // A second tap finds it already back.
  if (await prisma.calendarItem.findFirst({ where: { id: row.id, userId }, select: { id: true } })) return;
  await prisma.$transaction([
    prisma.calendarItem.create({
      data: {
        ...row,
        userId,
        recurrenceRule: rule ? (rule as Prisma.InputJsonValue) : Prisma.DbNull,
      },
    }),
    prisma.timeEntry.updateMany({
      where: { userId, id: { in: timeEntryIds }, calendarEventId: null },
      data: { calendarEventId: row.id },
    }),
  ]);
  // The delete marked a locked block's original plan as removed; clear that.
  const baseline = await findLatestEvent(userId, PLAN_BASELINE_EVENT, row.id);
  if ((baseline?.meta as { removed?: unknown } | null)?.removed === true) {
    await recordEvent({
      userId,
      tool: "calendar",
      type: PLAN_BASELINE_EVENT,
      refId: row.id,
      meta: { ...baselineMeta(row), restored: true },
    });
  }
  await recordEvent({
    userId,
    tool: "calendar",
    type: "calendar.restored",
    refId: row.id,
    meta: { title: row.title },
  });
}
