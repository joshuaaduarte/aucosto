// People reminders: keep-in-touch cadences (event log, no table), the last
// time you were in touch with each person, and the combined list the hub's
// People card, the morning push and the assistant snapshot read.
// Reads degrade to empty: reminders are a nudge, never a reason to fail a page.

import "server-only";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { getDueFollowUps, listPersons } from "@/lib/services/rolodex";
import { listGifts } from "@/lib/services/rolodex-gifts";
import { giftCountsByPerson } from "@/lib/rolodex-gifts";
import {
  KEEP_IN_TOUCH_EVENT,
  buildPeopleReminders,
  cadencesFromEvents,
  keepInTouchStatuses,
  type KeepInTouchStatus,
  type PeopleReminder,
} from "@/lib/rolodex-reminders";

export type KeepInTouchState = {
  cadences: Map<string, number>;
  setAt: Map<string, Date>;
};

/** Every person's cadence (newest setting wins). Empty on failure. */
export async function loadKeepInTouch(userId: string): Promise<KeepInTouchState> {
  requireCan(userId, "rolodex", "read");
  try {
    const events = await listEventsOfTypeSince(userId, KEEP_IN_TOUCH_EVENT, new Date(0), { limit: 2000 });
    const setAt = new Map<string, Date>();
    for (const event of events) {
      if (event.refId && !setAt.has(event.refId)) setAt.set(event.refId, event.at);
    }
    return { cadences: cadencesFromEvents(events), setAt };
  } catch (error) {
    console.error("[rolodex] loadKeepInTouch failed", error);
    return { cadences: new Map(), setAt: new Map() };
  }
}

/** Set (days > 0) or turn off (null) how often to be in touch with someone. */
export async function setKeepInTouch(
  userId: string,
  personId: string,
  days: number | null,
  personName?: string,
): Promise<void> {
  requireCan(userId, "rolodex", "write");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: KEEP_IN_TOUCH_EVENT,
    refId: personId,
    meta: { days: days && days > 0 ? Math.round(days) : null, ...(personName ? { personName } : {}) },
  });
}

/**
 * The last time you were in touch with each person: a logged interaction, a
 * time entry they were on, or an @mention of them. Each source is read on
 * its own so a missing table only drops that source.
 */
export async function listLastContacts(userId: string): Promise<Map<string, string>> {
  requireCan(userId, "rolodex", "read");
  const out = new Map<string, string>();
  const take = (rows: Array<{ personId: string; at: Date | null }>) => {
    for (const row of rows) {
      if (!row.at) continue;
      const iso = new Date(row.at).toISOString();
      const seen = out.get(row.personId);
      if (!seen || iso > seen) out.set(row.personId, iso);
    }
  };
  const sources = [
    `SELECT "personId", MAX("occurredAt") AS at FROM "RolodexInteraction"
     WHERE "userId" = $1 AND "occurredAt" <= NOW() GROUP BY "personId"`,
    `SELECT tp."personId", MAX(t."startedAt") AS at FROM "TimeEntryPerson" tp
     JOIN "TimeEntry" t ON t."id" = tp."timeEntryId"
     WHERE tp."userId" = $1 GROUP BY tp."personId"`,
    `SELECT "personId", MAX("createdAt") AS at FROM "RolodexMention"
     WHERE "userId" = $1 AND "personId" IS NOT NULL GROUP BY "personId"`,
  ];
  for (const sql of sources) {
    try {
      take(await prisma.$queryRawUnsafe<Array<{ personId: string; at: Date | null }>>(sql, userId));
    } catch (error) {
      console.error("[rolodex] listLastContacts source failed", error);
    }
  }
  return out;
}

/** Where everyone with a cadence stands, most overdue first. */
export async function listKeepInTouchStatuses(userId: string, now: Date): Promise<KeepInTouchStatus[]> {
  requireCan(userId, "rolodex", "read");
  const keep = await loadKeepInTouch(userId);
  if (keep.cadences.size === 0) return [];
  const [people, lastContacts] = await Promise.all([listPersons(userId), listLastContacts(userId)]);
  return keepInTouchStatuses({
    people: people.map((person) => ({ id: person.id, name: person.displayName })),
    cadences: keep.cadences,
    cadenceSetAt: keep.setAt,
    lastContacts,
    now,
  });
}

/** Birthdays this week, follow-ups due and people it's been too long with. */
export async function loadPeopleReminders(userId: string, now: Date): Promise<PeopleReminder[]> {
  requireCan(userId, "rolodex", "read");
  try {
    const [people, followUps, keepInTouch, gifts] = await Promise.all([
      listPersons(userId),
      getDueFollowUps(userId),
      listKeepInTouchStatuses(userId, now),
      listGifts(userId),
    ]);
    return buildPeopleReminders({
      birthdays: people
        .filter((person) => person.birthday && person.contactKind !== "organization" && person.contactKind !== "group")
        .map((person) => ({ personId: person.id, name: person.displayName, birthday: person.birthday })),
      followUps: followUps.map((followUp) => ({
        personId: followUp.personId,
        name: followUp.personName,
        title: followUp.title,
        followUpDate: followUp.followUpDate,
      })),
      keepInTouch,
      giftCounts: giftCountsByPerson(gifts),
      now,
    });
  } catch (error) {
    console.error("[rolodex] loadPeopleReminders failed", error);
    return [];
  }
}
