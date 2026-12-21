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
  LEARNED_SNOOZE_DAYS,
  LEARNED_SNOOZE_EVENT,
  buildPeopleReminders,
  cadencesFromEvents,
  keepInTouchStatuses,
  learnedKeepInTouchStatuses,
  learnedRhythm,
  snoozedPeople,
  type KeepInTouchStatus,
  type LearnedRhythm,
  type PeopleReminder,
} from "@/lib/rolodex-reminders";
import { localDayKey } from "@/lib/person-names";
import { loadCircle, setInCircle } from "@/lib/services/rolodex-circle";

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

/**
 * The local days you were in touch with each person in the last year: any
 * interaction (by hand, @mention or automatic) or a time entry they were on.
 * Empty on failure.
 */
export async function listContactDays(userId: string, now: Date): Promise<Map<string, string[]>> {
  requireCan(userId, "rolodex", "read");
  const since = new Date(now);
  since.setDate(since.getDate() - 366);
  const days = new Map<string, Set<string>>();
  const take = (rows: Array<{ personId: string; at: Date | null }>) => {
    for (const row of rows) {
      if (!row.at) continue;
      const set = days.get(row.personId) ?? new Set<string>();
      set.add(localDayKey(new Date(row.at)));
      days.set(row.personId, set);
    }
  };
  // Boundaries are computed here and passed as timestamps (lessons #2).
  const sources = [
    `SELECT "personId", "occurredAt" AS at FROM "RolodexInteraction"
     WHERE "userId" = $1 AND "occurredAt" >= $2::timestamptz AND "occurredAt" <= $3::timestamptz`,
    `SELECT tp."personId", t."startedAt" AS at FROM "TimeEntryPerson" tp
     JOIN "TimeEntry" t ON t."id" = tp."timeEntryId"
     WHERE tp."userId" = $1 AND t."startedAt" >= $2::timestamptz AND t."startedAt" <= $3::timestamptz`,
  ];
  for (const sql of sources) {
    try {
      take(
        await prisma.$queryRawUnsafe<Array<{ personId: string; at: Date | null }>>(
          sql,
          userId,
          since.toISOString(),
          now.toISOString(),
        ),
      );
    } catch (error) {
      console.error("[rolodex] listContactDays source failed", error);
    }
  }
  return new Map([...days].map(([personId, set]) => [personId, [...set]]));
}

export type LearnedState = {
  rhythms: Map<string, LearnedRhythm>;
  snoozed: Set<string>;
  contactDays: Map<string, string[]>;
};

/** Everyone's learned rhythm (3+ contact days this year) and who said "Not now". */
export async function loadLearnedRhythms(userId: string, now: Date): Promise<LearnedState> {
  requireCan(userId, "rolodex", "read");
  try {
    const since = new Date(now.getTime() - LEARNED_SNOOZE_DAYS * 86_400_000);
    const [contactDays, snoozes] = await Promise.all([
      listContactDays(userId, now),
      listEventsOfTypeSince(userId, LEARNED_SNOOZE_EVENT, since, { limit: 1000 }),
    ]);
    const rhythms = new Map<string, LearnedRhythm>();
    for (const [personId, days] of contactDays) {
      const rhythm = learnedRhythm(days, now);
      if (rhythm) rhythms.set(personId, rhythm);
    }
    return { rhythms, snoozed: snoozedPeople(snoozes, now), contactDays };
  } catch (error) {
    console.error("[rolodex] loadLearnedRhythms failed", error);
    return { rhythms: new Map(), snoozed: new Set(), contactDays: new Map() };
  }
}

/** "Not now" on a learned keep-in-touch nudge: quiet for 30 days. */
export async function snoozeLearnedNudge(userId: string, personId: string, personName?: string): Promise<void> {
  requireCan(userId, "rolodex", "write");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: LEARNED_SNOOZE_EVENT,
    refId: personId,
    meta: personName ? { personName, days: LEARNED_SNOOZE_DAYS } : { days: LEARNED_SNOOZE_DAYS },
  });
}

/**
 * Where everyone with a cadence stands, most overdue first, then the people
 * due by their learned rhythm (no cadence set, not snoozed), marked learned.
 */
export async function listKeepInTouchStatuses(userId: string, now: Date): Promise<KeepInTouchStatus[]> {
  requireCan(userId, "rolodex", "read");
  const [keep, people, lastContacts, learned, circle] = await Promise.all([
    loadKeepInTouch(userId),
    listPersons(userId),
    listLastContacts(userId),
    loadLearnedRhythms(userId, now),
    loadCircle(userId),
  ]);
  const named = people.map((person) => ({ id: person.id, name: person.displayName }));
  const manual = keepInTouchStatuses({
    people: named,
    cadences: keep.cadences,
    cadenceSetAt: keep.setAt,
    lastContacts,
    now,
  });
  const learnedDue = learnedKeepInTouchStatuses({
    // Once there is an inner circle, only its people get "been a while" nudges.
    people: people
      .filter((person) => person.contactKind === "person" && (circle.size === 0 || circle.has(person.id)))
      .map((person) => ({ id: person.id, name: person.displayName })),
    contactDays: learned.contactDays,
    // Any setting, on or off, means the person chose: no learned nudge.
    manual: new Set(keep.setAt.keys()),
    snoozed: learned.snoozed,
    lastContacts,
    now,
  });
  return [...manual, ...learnedDue];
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

export type CirclePick = { personId: string; name: string; inCircle: boolean; cadenceDays: number | null };

/**
 * Save the inner-circle screen: membership for each person whose tick
 * changed, and the cadence for each person in the circle when it differs
 * from what's set.
 */
export async function saveCircle(
  userId: string,
  picks: CirclePick[],
): Promise<{ added: number; removed: number; cadences: number }> {
  requireCan(userId, "rolodex", "write");
  const [current, keep] = await Promise.all([loadCircle(userId), loadKeepInTouch(userId)]);
  let added = 0;
  let removed = 0;
  let cadences = 0;
  for (const pick of picks) {
    if (pick.inCircle !== current.has(pick.personId)) {
      await setInCircle(userId, pick.personId, pick.inCircle, pick.name);
      if (pick.inCircle) added += 1;
      else removed += 1;
    }
    if (!pick.inCircle) continue;
    const existing = keep.cadences.get(pick.personId) ?? null;
    // "No reminder" is recorded too, so a learned nudge doesn't come anyway.
    if (existing !== pick.cadenceDays || !keep.setAt.has(pick.personId)) {
      await setKeepInTouch(userId, pick.personId, pick.cadenceDays, pick.name);
      cadences += 1;
    }
  }
  return { added, removed, cadences };
}
