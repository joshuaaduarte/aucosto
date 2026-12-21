// Read-only people lookups for agents: the Rolodex list, one person's profile
// (notes, preferences, gift ideas, recent interactions, gift lists,
// keep-in-touch) and the gift lists. Lets an agent answer "prep me for my 1:1
// with X" or "what should I get Mom?". A cross-tool orchestrator: services
// only, no prisma.

import "server-only";
import { loadCircle } from "@/lib/services/rolodex-circle";
import { z } from "zod";
import {
  getLinkedTimeEntries,
  getPerson,
  listPersons,
  listRelationsForEntity,
} from "@/lib/services/rolodex";
import { listLastContacts, loadKeepInTouch, loadLearnedRhythms } from "@/lib/services/rolodex-reminders";
import { listGifts, listOccasions } from "@/lib/services/rolodex-gifts";
import { resolvePersonByName, personResolutionError } from "@/lib/assistant-action-executor/shared";
import { birthdayMonthDay, daysUntilBirthday } from "@/lib/rolodex-reminders";

const RELATIONSHIPS = ["family", "friend", "coworker", "vendor", "acquaintance", "other", "pet", "organization"] as const;

export const peopleQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  relationship: z.enum(RELATIONSHIPS).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
export type PeopleQuery = z.infer<typeof peopleQuerySchema>;

export const personQuerySchema = z
  .object({
    id: z.string().trim().min(1).max(100).optional(),
    name: z.string().trim().min(1).max(200).optional(),
  })
  .refine((value) => value.id || value.name, { message: "Pass id or name" });
export type PersonQuery = z.infer<typeof personQuerySchema>;

function monthDay(iso: string | null): string | null {
  if (!iso) return null;
  const md = birthdayMonthDay(iso);
  if (!md) return null;
  return `${String(md.month + 1).padStart(2, "0")}-${String(md.day).padStart(2, "0")}`;
}

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const d = new Date(iso);
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((a - b) / 86_400_000));
}

export interface AssistantPersonRow {
  personId: string;
  name: string;
  kind: string;
  relationshipType: string | null;
  organization: string | null;
  /** MM-DD (the year is often unknown). */
  birthday: string | null;
  daysUntilBirthday: number | null;
  lastContactAt: string | null;
  daysSinceContact: number | null;
  keepInTouchDays: number | null;
  /** Days past the keep-in-touch cadence; negative = not due yet. */
  keepInTouchOverdueBy: number | null;
  /** Usual days between contacts, learned from history (3+ contact days this year). */
  learnedRhythmDays: number | null;
  /** True when there's no cadence set and it's been too long by the learned rhythm (and not snoozed). */
  learnedNudgeDue: boolean;
  /** Ticked into the inner circle ("Your people" on the Rolodex). */
  inCircle: boolean;
}

function learnedFields(
  personId: string,
  keep: { setAt: Map<string, Date> },
  learned: Awaited<ReturnType<typeof loadLearnedRhythms>>,
): { learnedRhythmDays: number | null; learnedNudgeDue: boolean } {
  const rhythm = learned.rhythms.get(personId) ?? null;
  return {
    learnedRhythmDays: rhythm?.usualGapDays ?? null,
    learnedNudgeDue: !!rhythm?.due && !keep.setAt.has(personId) && !learned.snoozed.has(personId),
  };
}

export async function fetchAssistantPeople(
  userId: string,
  query: PeopleQuery,
): Promise<{ items: AssistantPersonRow[]; count: number; total: number }> {
  const now = new Date();
  const [people, lastContacts, keep, learned, circle] = await Promise.all([
    listPersons(userId, { search: query.q || undefined, relationshipType: query.relationship }),
    listLastContacts(userId),
    loadKeepInTouch(userId),
    loadLearnedRhythms(userId, now),
    loadCircle(userId),
  ]);
  const items = people.map((person): AssistantPersonRow => {
    const lastContactAt = lastContacts.get(person.id) ?? person.lastInteractionAt ?? null;
    const since = daysSince(lastContactAt, now);
    const cadence = keep.cadences.get(person.id) ?? null;
    return {
      personId: person.id,
      name: person.displayName,
      kind: person.contactKind,
      relationshipType: person.relationshipType,
      organization: person.organization,
      birthday: monthDay(person.birthday),
      daysUntilBirthday: daysUntilBirthday(person.birthday, now),
      lastContactAt,
      daysSinceContact: since,
      keepInTouchDays: cadence,
      keepInTouchOverdueBy: cadence && since !== null ? since - cadence : null,
      ...learnedFields(person.id, keep, learned),
      inCircle: circle.has(person.id),
    };
  });
  // Your people first, then the rest in the usual order.
  items.sort((a, b) => Number(b.inCircle) - Number(a.inCircle));
  return { items: items.slice(0, query.limit), count: Math.min(items.length, query.limit), total: items.length };
}

export type AssistantPersonResult =
  | { ok: true; person: Record<string, unknown> }
  | { ok: false; error: string; candidates?: Array<{ id: string; name: string }> };

export async function fetchAssistantPerson(userId: string, query: PersonQuery): Promise<AssistantPersonResult> {
  let personId = query.id ?? null;
  if (!personId && query.name) {
    const resolved = await resolvePersonByName(userId, query.name);
    if (!resolved.found) {
      return {
        ok: false,
        error: personResolutionError(query.name, resolved.candidates, resolved.suggestion),
        candidates: resolved.candidates,
      };
    }
    personId = resolved.match.id;
  }
  const person = personId ? await getPerson(userId, personId) : null;
  if (!person) return { ok: false, error: "No contact with that id." };

  const now = new Date();
  const [relations, linkedTime, gifts, lastContacts, keep, learned] = await Promise.all([
    listRelationsForEntity(userId, person.id),
    getLinkedTimeEntries(userId, person.id),
    listGifts(userId),
    listLastContacts(userId),
    loadKeepInTouch(userId),
    loadLearnedRhythms(userId, now),
  ]);
  const lastContactAt = lastContacts.get(person.id) ?? person.lastInteractionAt ?? null;
  const cadence = keep.cadences.get(person.id) ?? null;
  const since = daysSince(lastContactAt, now);

  return {
    ok: true,
    person: {
      personId: person.id,
      name: person.displayName,
      firstName: person.firstName,
      lastName: person.lastName,
      aliases: person.aliases,
      kind: person.contactKind,
      relationshipType: person.relationshipType,
      organization: person.organization,
      birthday: monthDay(person.birthday),
      daysUntilBirthday: daysUntilBirthday(person.birthday, now),
      importantDates: person.importantDates,
      emails: person.emails.map((field) => field.value),
      phones: person.phones.map((field) => field.value),
      notes: person.notes,
      preferences: person.preferences,
      communicationNotes: person.communicationNotes,
      collaborationNotes: person.collaborationNotes,
      sensitivities: person.sensitivities,
      giftIdeas: person.giftIdeas,
      giftLists: gifts
        .filter((gift) => gift.personId === person.id)
        .map((gift) => ({
          giftId: gift.id,
          occasion: gift.occasion,
          idea: gift.idea,
          priceCents: gift.priceCents,
          status: gift.status,
        })),
      lastContactAt,
      daysSinceContact: since,
      keepInTouchDays: cadence,
      keepInTouchOverdueBy: cadence && since !== null ? since - cadence : null,
      ...learnedFields(person.id, keep, learned),
      openFollowUps: person.interactions
        .filter((interaction) => interaction.followUpNeeded)
        .map((interaction) => ({
          interactionId: interaction.id,
          title: interaction.title,
          followUpDate: interaction.followUpDate,
        })),
      recentInteractions: person.interactions.slice(0, 20).map((interaction) => ({
        interactionId: interaction.id,
        occurredAt: interaction.occurredAt,
        title: interaction.title,
        body: interaction.body,
        source: interaction.sourceTool,
        automatic: interaction.sourceTool === "auto",
      })),
      recentTimeTogether: linkedTime.map((entry) => ({ title: entry.title, startedAt: entry.startedAt })),
      relations: relations.map((relation) => ({
        type: relation.type,
        label: relation.label,
        with: relation.fromEntityId === person.id ? relation.toEntityName : relation.fromEntityName,
      })),
    },
  };
}

export async function fetchAssistantGifts(userId: string) {
  const occasions = await listOccasions(userId);
  return {
    occasions: occasions.map((occasion) => ({
      occasion: occasion.name,
      budgetCents: occasion.budgetCents,
      plannedCents: occasion.plannedCents,
      boughtCents: occasion.boughtCents,
      giftCount: occasion.giftCount,
      boughtCount: occasion.boughtCount,
      gifts: occasion.people.flatMap((person) =>
        person.gifts.map((gift) => ({
          giftId: gift.id,
          personId: person.personId,
          personName: person.personName,
          idea: gift.idea,
          priceCents: gift.priceCents,
          status: gift.status,
        })),
      ),
    })),
    count: occasions.length,
  };
}
