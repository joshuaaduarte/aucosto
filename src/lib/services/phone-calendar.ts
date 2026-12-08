// The iPhone app's calendars, both ways (build 3). Part of the calendar tool.
// - In: the events on the phone's calendars (iCloud, Google, work) arrive
//   from the app and are mirrored into CalendarItem as the read-only pseudo
//   feed "phone" (sourceTool "feed", sourceRefId "phone", externalId
//   "phone:<key>"), so every linked-calendar rule applies: read-only, offered
//   in "Did these happen?", tinted like a linked calendar.
// - Out: the app asks for Aucosto's own blocks and keeps them in a calendar
//   called "Aucosto" on the phone.

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { recordEvent } from "@/lib/services/events";
import { listCalendarItems } from "@/lib/services/calendar";
import { FEED_SOURCE_TOOL } from "@/lib/services/calendar-feeds";
import { PHONE_FEED_ID, phoneEventRows, type PhoneEvent } from "@/lib/phone-sync";

export type PhoneSyncResult = { created: number; updated: number; removed: number; kept: number };

/** Replace the phone's mirrored events inside [from, to) with these. */
export async function syncPhoneEvents(
  userId: string,
  events: PhoneEvent[],
  window: { from: Date; to: Date },
): Promise<PhoneSyncResult> {
  requireCan(userId, "calendar", "write");
  // Events a pasted iCal link already brings in aren't stored twice.
  const linked = await prisma.calendarItem.findMany({
    where: {
      userId,
      sourceTool: FEED_SOURCE_TOOL,
      sourceRefId: { not: PHONE_FEED_ID },
      startsAt: { lt: window.to },
      endsAt: { gt: window.from },
    },
    select: { title: true, startsAt: true },
  });
  const rows = phoneEventRows(events, linked);
  const existing = await prisma.calendarItem.findMany({
    where: { userId, sourceTool: FEED_SOURCE_TOOL, sourceRefId: PHONE_FEED_ID },
    select: { id: true, externalId: true, title: true, startsAt: true, endsAt: true, allDay: true, location: true, notes: true },
  });
  const byExternal = new Map(existing.map((row) => [row.externalId, row]));
  const seen = new Set<string>();
  const creates: Prisma.CalendarItemCreateManyInput[] = [];
  const updates: Array<() => Promise<unknown>> = [];
  for (const row of rows) {
    seen.add(row.externalId);
    const current = byExternal.get(row.externalId);
    const data = {
      title: row.title,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      allDay: row.allDay,
      location: row.location,
      notes: row.notes,
      status: row.status,
    };
    if (!current) {
      creates.push({ userId, kind: "external", sourceTool: FEED_SOURCE_TOOL, sourceRefId: PHONE_FEED_ID, externalId: row.externalId, ...data });
      continue;
    }
    const changed =
      current.title !== data.title ||
      current.startsAt.getTime() !== data.startsAt.getTime() ||
      current.endsAt.getTime() !== data.endsAt.getTime() ||
      current.allDay !== data.allDay ||
      current.location !== data.location ||
      current.notes !== data.notes;
    if (changed) updates.push(() => prisma.calendarItem.update({ where: { id: current.id }, data }));
  }
  const staleIds = existing
    .filter((row) => row.externalId && !seen.has(row.externalId) && row.endsAt > window.from && row.startsAt < window.to)
    .map((row) => row.id);

  if (creates.length > 0) await prisma.calendarItem.createMany({ data: creates, skipDuplicates: true });
  for (let i = 0; i < updates.length; i += 20) {
    await Promise.all(updates.slice(i, i + 20).map((run) => run()));
  }
  if (staleIds.length > 0) await prisma.calendarItem.deleteMany({ where: { userId, id: { in: staleIds } } });

  const result = { created: creates.length, updated: updates.length, removed: staleIds.length, kept: rows.length };
  if (result.created + result.updated + result.removed > 0) {
    await recordEvent({ userId, tool: "calendar", type: "calendar.phone_synced", meta: result });
  }
  return result;
}

export type PhonePlanBlock = { id: string; title: string; start: string; end: string; notes: string | null };

/** Aucosto's own blocks (not linked-calendar events) to keep on the phone. */
export async function listPlanBlocksForPhone(
  userId: string,
  window: { from: Date; to: Date },
): Promise<PhonePlanBlock[]> {
  const items = await listCalendarItems(userId, window);
  return items
    .filter((item) => item.sourceTool !== FEED_SOURCE_TOOL && !item.allDay)
    .slice(0, 400)
    .map((item) => ({
      id: item.id,
      title: item.title,
      start: item.startsAt.toISOString(),
      end: item.endsAt.toISOString(),
      notes: "Planned in Aucosto",
    }));
}

/** Forget everything the phone sent (the person turned phone calendars off). */
export async function clearPhoneEvents(userId: string): Promise<number> {
  requireCan(userId, "calendar", "write");
  const { count } = await prisma.calendarItem.deleteMany({
    where: { userId, sourceTool: FEED_SOURCE_TOOL, sourceRefId: PHONE_FEED_ID },
  });
  return count;
}
