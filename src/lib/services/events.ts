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
import { type EventAsk, planEventReads, rowsForAsk } from "@/lib/event-batch";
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

type WaitingAsk = { ask: EventAsk; resolve: (rows: Event[]) => void; reject: (error: unknown) => void };
const waitingAsks = new Map<string, WaitingAsk[]>();

/**
 * Tools whose devices log all day. Their reads can walk many rows, so each of
 * these tools gets its own trip instead of holding up everything else.
 */
const BUSY_TOOLS = new Set(["phone", "location", "health"]);

/**
 * Events of one type since a moment, newest first. Asks made at the same
 * moment for the same person go to the database together: a page's dozens of
 * small event reads become one trip.
 */
function readEventsTogether(userId: string, ask: EventAsk): Promise<Event[]> {
  return new Promise((resolve, reject) => {
    const waiting = waitingAsks.get(userId);
    if (waiting) {
      waiting.push({ ask, resolve, reject });
      return;
    }
    waitingAsks.set(userId, [{ ask, resolve, reject }]);
    setImmediate(() => {
      const asks = waitingAsks.get(userId) ?? [];
      waitingAsks.delete(userId);
      answerAsks(userId, asks);
    });
  });
}

function answerAsks(userId: string, waiting: WaitingAsk[]): void {
  const { reads, answeredBy } = planEventReads(waiting.map((entry) => entry.ask));
  const trips = new Map<string, EventAsk[]>();
  for (const read of reads) {
    const tool = toolForEventType(read.type);
    const trip = tool === null ? `alone:${read.type}` : BUSY_TOOLS.has(tool) ? tool : "rest";
    trips.set(trip, [...(trips.get(trip) ?? []), read]);
  }
  const answers = new Map<EventAsk, Promise<Event[]>>();
  for (const [trip, asks] of trips) {
    if (asks.length === 1 || trip.startsWith("alone:")) {
      for (const ask of asks) answers.set(ask, readEventsAlone(userId, ask));
      continue;
    }
    const groups = readEventGroups(userId, asks);
    asks.forEach((ask, index) => {
      // One bad read shouldn't blank every card on the page: ask again alone.
      answers.set(ask, groups.then((found) => found[index]!, () => readEventsAlone(userId, ask)));
    });
  }
  waiting.forEach(({ ask, resolve, reject }, index) => {
    answers.get(reads[answeredBy[index]!]!)!.then((rows) => resolve(rowsForAsk(rows, ask)), reject);
  });
}

function readEventsAlone(userId: string, ask: EventAsk): Promise<Event[]> {
  return prisma.event.findMany({
    where: { userId, ...ofType(ask.type), at: { gte: ask.since } },
    orderBy: { at: "desc" },
    take: ask.limit,
  });
}

/** Several asks in one query; the answer lists each ask's rows in the asks' order. */
async function readEventGroups(userId: string, asks: EventAsk[]): Promise<Event[][]> {
  const tools = asks.map((ask) => toolForEventType(ask.type)!);
  const types = asks.map((ask) => ask.type);
  const sinces = asks.map((ask) => ask.since.toISOString());
  const limits = asks.map((ask) => ask.limit);
  const rows = await prisma.$queryRaw<Array<Event & { ask: number }>>`
    SELECT asks."n"::int AS "ask", found.*
    FROM unnest(${tools}::text[], ${types}::text[], ${sinces}::text[], ${limits}::int[])
      WITH ORDINALITY AS asks("tool", "type", "since", "limit", "n")
    CROSS JOIN LATERAL (
      SELECT "id", "userId", "tool", "type", "refId", "meta", "at"
      FROM "Event"
      WHERE "userId" = ${userId}
        AND "tool" = asks."tool"
        AND "type" = asks."type"
        AND "at" >= (asks."since"::timestamptz AT TIME ZONE 'UTC')
      ORDER BY "at" DESC
      LIMIT asks."limit"
    ) found
    ORDER BY asks."n", found."at" DESC
  `;
  const groups: Event[][] = asks.map(() => []);
  for (const { ask, ...event } of rows) groups[ask - 1]!.push(event);
  return groups;
}

/** Events of one type since a moment, newest first. */
async function listEventsOfTypeSinceUncached(
  userId: string,
  type: string,
  since: Date,
  options: { limit?: number; refId?: string } = {},
): Promise<Event[]> {
  requireCan(userId, "events", "read");
  // Reads kept to one ref can't share the page's joint trip.
  if (options.refId) {
    return prisma.event.findMany({
      where: { userId, ...ofType(type), at: { gte: since }, refId: options.refId },
      orderBy: { at: "desc" },
      take: options.limit ?? 200,
    });
  }
  return readEventsTogether(userId, { type, since, limit: options.limit ?? 200 });
}

export const listEventsOfTypeSince = memoPerRequest("listEventsOfTypeSince", listEventsOfTypeSinceUncached);

/** Most recent event of one type (optionally for one refId), or null. */
async function findLatestEventUncached(
  userId: string,
  type: string,
  refId?: string,
): Promise<Event | null> {
  requireCan(userId, "events", "read");
  if (!refId) return (await readEventsTogether(userId, { type, since: new Date(0), limit: 1 }))[0] ?? null;
  return prisma.event.findFirst({
    where: { userId, ...ofType(type), refId },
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
 * eight weeks of activity is a few thousand small rows. `leaveOutDevices`
 * skips what the phone and watch log by themselves (most rows by far), for
 * callers that only count what someone did in the app.
 */
async function listUsageEventsUncached(
  userIds: string[],
  from: Date,
  to: Date,
  options: { leaveOutDevices?: boolean } = {},
): Promise<UsageEventRow[]> {
  for (const userId of userIds) requireCan(userId, "events", "read");
  if (userIds.length === 0) return [];
  return prisma.event.findMany({
    where: {
      userId: { in: userIds },
      at: { gte: from, lt: to },
      ...(options.leaveOutDevices ? { tool: { notIn: [...BUSY_TOOLS] } } : {}),
    },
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
