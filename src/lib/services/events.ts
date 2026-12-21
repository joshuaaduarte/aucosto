// Canonical activity-log writer. Tool services call recordEvent() after a
// successful mutation; readers (future "what happened today" widget, agent
// summaries, debugging) read from prisma.event.* through their own service
// once a real consumer exists.
//
// We deliberately do NOT wrap (mutation + recordEvent) in a transaction at
// V1 — losing one event row on a crash is acceptable for personal use, and
// dragging Prisma's interactive transactions through every write costs
// complexity we don't yet need. Revisit if/when an agent depends on the log
// for state reconstruction.

import "server-only";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { requireCan } from "@/lib/auth/can";
import { Prisma, type Event } from "@/generated/prisma/client";
import type { Tool } from "@/lib/auth/can";
import { currentActorUserId, currentActorVia } from "@/lib/actor";
import { toolForEventType, toolsForEventTypes } from "@/lib/event-tool";
import { createPastDaysCache } from "@/lib/past-days-cache";
import { forgetRequestReads, memoPerRequest } from "@/lib/request-memo";

export type EventInput = {
  userId: string;
  tool: Tool;
  type: string; // "{tool}.{verb}", e.g. "time.started"
  refId?: string | null;
  meta?: Prisma.InputJsonValue | null;
};

/** Narrow a read by type to its tool as well, so it can use the (userId, tool, at) index. */
function ofType(type: string): { type: string; tool?: string } {
  const tool = toolForEventType(type);
  return tool ? { type, tool } : { type };
}

function ofTypes(types: string[]): { type: { in: string[] }; tool?: { in: string[] } } {
  const tools = toolsForEventTypes(types);
  return tools ? { type: { in: types }, tool: { in: tools } } : { type: { in: types } };
}

export async function listRecentEvents(
  userId: string,
  options: { limit?: number } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  return prisma.event.findMany({
    where: { userId },
    orderBy: { at: "desc" },
    take: options.limit ?? 5,
  });
}

/**
 * A marker for "the newest thing that changed" across these data scopes: the
 * id + time of the latest event. Open screens poll it (/api/live) and redraw
 * when it moves, so writes from elsewhere (an agent, the phone, another tab)
 * show up without a reload. Every tool mutation records an event, so this is
 * the cheapest single signal that something changed.
 */
export async function latestEventMarker(userIds: string[]): Promise<string | null> {
  const ids = [...new Set(userIds)];
  for (const id of ids) requireCan(id, "events", "read");
  if (ids.length === 0) return null;
  const latest = await prisma.event.findFirst({
    where: { userId: { in: ids } },
    orderBy: { at: "desc" },
    select: { id: true, at: true },
  });
  return latest ? `${latest.at.getTime()}:${latest.id}` : null;
}

/** How many events of one type this user logged since `since` (rate limits). */
export async function countEventsSince(
  userId: string,
  type: string,
  since: Date,
): Promise<number> {
  requireCan(userId, "events", "read");
  return prisma.event.count({ where: { userId, ...ofType(type), at: { gte: since } } });
}

/** Most recent event of one type (optionally for one refId), or null. */
/** Events of one type since a moment, newest first. */
async function listEventsOfTypeSinceUncached(
  userId: string,
  type: string,
  since: Date,
  options: { limit?: number; refId?: string } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  return prisma.event.findMany({
    where: { userId, ...ofType(type), at: { gte: since }, ...(options.refId ? { refId: options.refId } : {}) },
    orderBy: { at: "desc" },
    take: options.limit ?? 200,
  });
}

export const listEventsOfTypeSince = memoPerRequest("listEventsOfTypeSince", listEventsOfTypeSinceUncached);

async function findLatestEventUncached(
  userId: string,
  type: string,
  refId?: string,
): Promise<Event | null> {
  requireCan(userId, "events", "read");
  return prisma.event.findFirst({
    where: { userId, ...ofType(type), ...(refId ? { refId } : {}) },
    orderBy: { at: "desc" },
  });
}

export const findLatestEvent = memoPerRequest("findLatestEvent", findLatestEventUncached);

/** Every event of these types, oldest first (small event-log-only stores, e.g. saved places). */
async function listEventsOfTypesUncached(
  userId: string,
  types: string[],
  options: { limit?: number } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  if (types.length === 0) return [];
  return prisma.event.findMany({
    where: { userId, ...ofTypes(types) },
    orderBy: { at: "asc" },
    take: options.limit ?? 2000,
  });
}

export const listEventsOfTypes = memoPerRequest("listEventsOfTypes", listEventsOfTypesUncached);

/** Every event of one type about any of these refIds (oldest first). */
async function listEventsForRefsUncached(
  userId: string,
  type: string,
  refIds: string[],
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  if (refIds.length === 0) return [];
  return prisma.event.findMany({
    where: { userId, ...ofType(type), refId: { in: refIds } },
    orderBy: { at: "asc" },
    take: 2000,
  });
}

export const listEventsForRefs = memoPerRequest("listEventsForRefs", listEventsForRefsUncached);

/**
 * Events of these types whose refId sorts in [fromRef, …) (and before `toRef`),
 * oldest first. For stores whose refId starts with a fixed-width time
 * ("stop:1797741234"), where "since" means when it happened, not when the
 * phone got round to sending it.
 */
async function listEventsFromRefUncached(
  userId: string,
  types: string[],
  fromRef: string,
  options: { toRef?: string; limit?: number } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  if (types.length === 0) return [];
  return prisma.event.findMany({
    where: { userId, ...ofTypes(types), refId: { gte: fromRef, ...(options.toRef ? { lt: options.toRef } : {}) } },
    orderBy: { at: "asc" },
    take: options.limit ?? 2000,
  });
}

export const listEventsFromRef = memoPerRequest("listEventsFromRef", listEventsFromRefUncached);

/**
 * Really deletes events of these types (all of them, or only refIds that sort
 * before `beforeRef`). The log is append-only otherwise; this exists for data
 * we promised not to keep (exact locations of stops).
 */
export async function deleteEventsOfTypes(
  userId: string,
  types: string[],
  options: { beforeRef?: string; refIds?: string[] } = {},
): Promise<number> {
  requireCan(userId, "events", "write");
  if (types.length === 0) return 0;
  const refId = options.refIds ? { in: options.refIds } : options.beforeRef ? { lt: options.beforeRef } : undefined;
  const result = await prisma.event.deleteMany({ where: { userId, type: { in: types }, ...(refId ? { refId } : {}) } });
  return result.count;
}

/** Scheduled clean-up, every account at once: rows of one type whose refId sorts before `beforeRef`. */
export async function pruneEventsBeforeRef(type: string, beforeRef: string): Promise<number> {
  const result = await prisma.event.deleteMany({ where: { type, refId: { lt: beforeRef } } });
  return result.count;
}

/** Recent events across several types (household activity feed). */
export async function listEventsByTool(
  userId: string,
  tools: string[],
  options: { limit?: number } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  return prisma.event.findMany({
    where: { userId, tool: { in: tools } },
    orderBy: { at: "desc" },
    take: options.limit ?? 10,
  });
}

/**
 * Stamp meta.actorUserId when someone other than the scope owner acted
 * (household data), and meta.via = "agent" when an external agent made the
 * write through the assistant API. Pure so it can be tested; object metas only.
 */
export function withActorMeta(
  meta: Prisma.InputJsonValue | null | undefined,
  scopeUserId: string,
  actorUserId: string | null,
  via: "agent" | null = null,
): Prisma.InputJsonValue | undefined {
  const extra: Record<string, Prisma.InputJsonValue> = {};
  if (actorUserId && actorUserId !== scopeUserId) extra.actorUserId = actorUserId;
  if (via) extra.via = via;
  if (Object.keys(extra).length === 0) return meta ?? undefined;
  if (meta == null) return extra;
  if (typeof meta === "object" && !Array.isArray(meta)) {
    return { ...(meta as Record<string, Prisma.InputJsonValue>), ...extra };
  }
  return meta;
}

export async function recordEvent(input: EventInput): Promise<void> {
  await prisma.event.create({
    data: {
      userId: input.userId,
      tool: input.tool,
      type: input.type,
      refId: input.refId ?? null,
      meta: withActorMeta(input.meta, input.userId, currentActorUserId(), currentActorVia()),
    },
  });
  // Something changed: reads memoized earlier in this render are stale now.
  forgetRequestReads();
  logger.info(
    {
      userId: input.userId,
      tool: input.tool,
      type: input.type,
      refId: input.refId ?? undefined,
    },
    "event recorded",
  );
}

/** The few event fields the usage page needs. */
export type UsageEventRow = {
  userId: string;
  type: string;
  at: Date;
  meta: Prisma.JsonValue | null;
  refId: string | null;
};

/**
 * Every event in a window for one or more data owners (the viewer plus the
 * household's shared data user), oldest first. Columns are kept minimal:
 * eight weeks of activity is a few thousand small rows.
 */
async function listUsageEventsUncached(
  userIds: string[],
  from: Date,
  to: Date,
): Promise<UsageEventRow[]> {
  for (const userId of userIds) requireCan(userId, "events", "read");
  if (userIds.length === 0) return [];
  return prisma.event.findMany({
    where: { userId: { in: userIds }, at: { gte: from, lt: to } },
    select: { userId: true, type: true, at: true, meta: true, refId: true },
    orderBy: { at: "asc" },
    take: 20000,
  });
}

export const listUsageEvents = memoPerRequest("listUsageEvents", listUsageEventsUncached);

/** One row per (owner, type, local day, agent stamp, actor) — see listEventDayRows. */
export type EventDayRow = {
  userId: string;
  type: string;
  day: string;
  via: string | null;
  actor: string | null;
};

/**
 * Every event ever, folded to one row per owner, type, local day and who
 * wrote it — enough to rebuild all-time show-up days (milestones, the year
 * grid) without reading each event. Days are cut in the server's pinned
 * timezone (src/instrumentation.ts), the same zone the streak uses.
 */
async function listEventDayRowsUncached(userIds: string[]): Promise<EventDayRow[]> {
  for (const userId of userIds) requireCan(userId, "events", "read");
  if (userIds.length === 0) return [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [past, current] = await Promise.all([
    pastEventDays.get(`${[...userIds].sort().join(",")}|${today.getTime()}`, () =>
      readEventDayRows(userIds, { before: today }),
    ),
    readEventDayRows(userIds, { from: today }),
  ]);
  return [...past, ...current];
}

/** Days before today can't gain events, so the big read is kept for half an hour. */
const pastEventDays = createPastDaysCache<EventDayRow[]>({ ttlMs: 30 * 60_000, maxEntries: 20 });

function readEventDayRows(
  userIds: string[],
  range: { before: Date } | { from: Date },
): Promise<EventDayRow[]> {
  const tz = process.env.TZ || "America/Los_Angeles";
  const window =
    "from" in range
      ? Prisma.sql`"at" >= (${range.from.toISOString()}::timestamptz AT TIME ZONE 'UTC')`
      : Prisma.sql`"at" < (${range.before.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  return prisma.$queryRaw<EventDayRow[]>`
    SELECT "userId",
           "type",
           to_char(("at" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS "day",
           "meta"->>'via' AS "via",
           "meta"->>'actorUserId' AS "actor"
    FROM "Event"
    WHERE "userId" = ANY(${userIds}::text[]) AND ${window}
    GROUP BY 1, 2, 3, 4, 5
    LIMIT 50000
  `;
}

export const listEventDayRows = memoPerRequest("listEventDayRows", listEventDayRowsUncached);
