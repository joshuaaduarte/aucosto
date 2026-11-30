// Suggested purchases: an agent proposes, a person approves. The suggestion
// is one event; approving it creates the real entry through addEntry (so shop
// rules, "who logged it" and budgets behave exactly like a typed purchase).
// See src/lib/finance-suggestions.ts.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { normalizeCategory } from "@/lib/finance-categories";
import {
  openPurchaseSuggestions,
  PURCHASE_SUGGESTED_EVENT,
  PURCHASE_SUGGESTION_APPROVED_EVENT,
  PURCHASE_SUGGESTION_DISMISSED_EVENT,
  SUGGESTION_WINDOW_DAYS,
  type PurchaseSuggestion,
} from "@/lib/finance-suggestions";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { addEntry } from "./tracking";

function windowStart(now: Date) {
  return new Date(now.getTime() - SUGGESTION_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

/** Record a suggestion. Writes no transaction. Returns the suggestion id. */
export async function suggestPurchase(
  userId: string,
  input: { amountCents: number; description: string; category?: string | null; dateKey: string },
): Promise<string> {
  requireCan(userId, "finance", "write");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error("Enter an amount above $0.");
  }
  const id = randomUUID();
  await recordEvent({
    userId,
    tool: "finance",
    type: PURCHASE_SUGGESTED_EVENT,
    refId: id,
    meta: {
      amountCents: input.amountCents,
      description: input.description.trim().replace(/\s+/g, " ").slice(0, 120) || "Spending",
      category: normalizeCategory(input.category),
      dateKey: input.dateKey,
    },
  });
  return id;
}

/** Suggestions waiting for an answer. Cosmetic read: [] on failure. */
export async function listOpenPurchaseSuggestions(
  userId: string,
  now: Date = new Date(),
): Promise<PurchaseSuggestion[]> {
  requireCan(userId, "finance", "read");
  try {
    const since = windowStart(now);
    const [suggested, approved, dismissed] = await Promise.all([
      listEventsOfTypeSince(userId, PURCHASE_SUGGESTED_EVENT, since),
      listEventsOfTypeSince(userId, PURCHASE_SUGGESTION_APPROVED_EVENT, since),
      listEventsOfTypeSince(userId, PURCHASE_SUGGESTION_DISMISSED_EVENT, since),
    ]);
    return openPurchaseSuggestions(suggested, [...approved, ...dismissed]);
  } catch (error) {
    console.error("[finance] suggestions read failed", error);
    return [];
  }
}

/** Approve: log it as a real purchase, then mark the suggestion answered. */
export async function approvePurchaseSuggestion(
  userId: string,
  suggestionId: string,
  byUserId: string | null,
): Promise<void> {
  requireCan(userId, "finance", "write");
  const suggestion = (await listOpenPurchaseSuggestions(userId)).find((s) => s.id === suggestionId);
  if (!suggestion) throw new Error("That suggestion was already answered.");
  const entry = await addEntry(userId, {
    amountCents: suggestion.amountCents,
    direction: "out",
    description: suggestion.description,
    category: suggestion.category,
    date: new Date(`${suggestion.dateKey}T12:00:00`),
    via: "quick_add",
    byUserId,
  });
  await recordEvent({
    userId,
    tool: "finance",
    type: PURCHASE_SUGGESTION_APPROVED_EVENT,
    refId: suggestionId,
    meta: { entryId: entry.id },
  });
}

export async function dismissPurchaseSuggestion(userId: string, suggestionId: string): Promise<void> {
  requireCan(userId, "finance", "write");
  await recordEvent({
    userId,
    tool: "finance",
    type: PURCHASE_SUGGESTION_DISMISSED_EVENT,
    refId: suggestionId,
  });
}
