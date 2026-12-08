// Gift lists per occasion, stored in the event log (see src/lib/rolodex-gifts.ts
// for the event shapes and the pure derivations). No table: an occasion's
// gifts are a handful of small events.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import {
  GIFT_BUDGET_EVENT,
  GIFT_SAVED_EVENT,
  budgetsFromEvents,
  cleanOccasion,
  giftsFromEvents,
  occasionKey,
  summarizeOccasions,
  type Gift,
  type GiftEventMeta,
  type GiftStatus,
  type OccasionSummary,
} from "@/lib/rolodex-gifts";

/** Gift lists older than this drop off (a year and a bit, so last year's
 *  Christmas list is still there to look back on). */
const GIFT_HISTORY_DAYS = 400;

function since(): Date {
  return new Date(Date.now() - GIFT_HISTORY_DAYS * 86_400_000);
}

/** Every current gift. Empty on failure. */
export async function listGifts(userId: string): Promise<Gift[]> {
  requireCan(userId, "rolodex", "read");
  try {
    const events = await listEventsOfTypeSince(userId, GIFT_SAVED_EVENT, since(), { limit: 2000 });
    return giftsFromEvents(events);
  } catch (error) {
    console.error("[rolodex] listGifts failed", error);
    return [];
  }
}

/** Occasions with budgets and gifts grouped by person. Empty on failure. */
export async function listOccasions(userId: string): Promise<OccasionSummary[]> {
  requireCan(userId, "rolodex", "read");
  try {
    const [gifts, budgetEvents] = await Promise.all([
      listGifts(userId),
      listEventsOfTypeSince(userId, GIFT_BUDGET_EVENT, since(), { limit: 500 }),
    ]);
    return summarizeOccasions(gifts, budgetsFromEvents(budgetEvents));
  } catch (error) {
    console.error("[rolodex] listOccasions failed", error);
    return [];
  }
}

export async function getGift(userId: string, giftId: string): Promise<Gift | null> {
  const gifts = await listGifts(userId);
  return gifts.find((gift) => gift.id === giftId) ?? null;
}

async function saveGiftEvent(userId: string, giftId: string, meta: GiftEventMeta): Promise<void> {
  await recordEvent({ userId, tool: "rolodex", type: GIFT_SAVED_EVENT, refId: giftId, meta });
}

export async function addGift(
  userId: string,
  input: {
    occasion: string;
    personId: string;
    personName: string;
    idea: string;
    priceCents?: number | null;
    status?: GiftStatus;
  },
): Promise<string> {
  requireCan(userId, "rolodex", "write");
  const occasion = cleanOccasion(input.occasion);
  const idea = input.idea.trim().slice(0, 200);
  if (!occasion) throw new Error("Name the occasion.");
  if (!idea) throw new Error("Say what the gift is.");
  const id = randomUUID();
  await saveGiftEvent(userId, id, {
    occasion,
    personId: input.personId,
    personName: input.personName,
    idea,
    priceCents: input.priceCents ?? null,
    status: input.status ?? "idea",
  });
  return id;
}

/** Change a gift's status, price or idea. Throws when it doesn't exist. */
export async function updateGift(
  userId: string,
  giftId: string,
  patch: { status?: GiftStatus; priceCents?: number | null; idea?: string },
): Promise<Gift> {
  requireCan(userId, "rolodex", "write");
  const gift = await getGift(userId, giftId);
  if (!gift) throw new Error("That gift isn't on a list any more.");
  const next: GiftEventMeta = {
    occasion: gift.occasion,
    personId: gift.personId,
    personName: gift.personName,
    idea: patch.idea?.trim() ? patch.idea.trim().slice(0, 200) : gift.idea,
    priceCents: patch.priceCents !== undefined ? patch.priceCents : gift.priceCents,
    status: patch.status ?? gift.status,
  };
  await saveGiftEvent(userId, giftId, next);
  return { ...gift, ...next, savedAt: new Date() };
}

export async function removeGift(userId: string, giftId: string): Promise<void> {
  requireCan(userId, "rolodex", "write");
  const gift = await getGift(userId, giftId);
  if (!gift) return;
  await saveGiftEvent(userId, giftId, {
    occasion: gift.occasion,
    personId: gift.personId,
    personName: gift.personName,
    idea: gift.idea,
    priceCents: gift.priceCents,
    status: gift.status,
    removed: true,
  });
}

export async function setOccasionBudget(
  userId: string,
  occasion: string,
  budgetCents: number | null,
): Promise<void> {
  requireCan(userId, "rolodex", "write");
  const name = cleanOccasion(occasion);
  if (!name) throw new Error("Name the occasion.");
  await recordEvent({
    userId,
    tool: "rolodex",
    type: GIFT_BUDGET_EVENT,
    refId: occasionKey(name),
    meta: { occasion: name, budgetCents: budgetCents && budgetCents > 0 ? budgetCents : null },
  });
}
