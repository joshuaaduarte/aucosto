// Suggested purchases: an agent proposes, a person approves. The suggestion
// is one event; approving it creates the real entry through addEntry (so shop
// rules, "who logged it" and budgets behave exactly like a typed purchase).
// See src/lib/finance-suggestions.ts.

import "server-only";
import { randomUUID } from "node:crypto";
import { requireCan } from "@/lib/auth/can";
import { normalizeCategory } from "@/lib/finance-categories";
import {
  localDateKey,
  openPurchaseSuggestions,
  planStatementSuggestions,
  PURCHASE_SUGGESTED_EVENT,
  PURCHASE_SUGGESTION_APPROVED_EVENT,
  PURCHASE_SUGGESTION_DISMISSED_EVENT,
  SUGGESTION_WINDOW_DAYS,
  STATEMENT_MATCH_DAYS,
  type PurchaseSuggestion,
  type StatementPlan,
  type StatementRow,
} from "@/lib/finance-suggestions";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listTransactions } from "./transactions";
import { addEntry } from "./tracking";

function windowStart(now: Date) {
  return new Date(now.getTime() - SUGGESTION_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

/** Record a suggestion. Writes no transaction. Returns the suggestion id. */
export async function suggestPurchase(
  userId: string,
  input: { amountCents: number; description: string; category?: string | null; dateKey: string; source?: "gift-list" },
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
      ...(input.source ? { source: input.source } : {}),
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

async function logSuggestion(userId: string, suggestion: PurchaseSuggestion, byUserId: string | null) {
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
    refId: suggestion.id,
    meta: { entryId: entry.id },
  });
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
  await logSuggestion(userId, suggestion, byUserId);
}

/**
 * "Log all": approve several suggestions a person is looking at. Ids that
 * were answered meanwhile are skipped. Returns how many were logged.
 */
export async function approvePurchaseSuggestions(
  userId: string,
  suggestionIds: string[],
  byUserId: string | null,
): Promise<number> {
  requireCan(userId, "finance", "write");
  const wanted = new Set(suggestionIds);
  const open = (await listOpenPurchaseSuggestions(userId)).filter((s) => wanted.has(s.id));
  for (const suggestion of open) await logSuggestion(userId, suggestion, byUserId);
  return open.length;
}

/** Sort statement rows against what is already logged or waiting. Read-only. */
export async function planPurchaseSuggestions(userId: string, rows: StatementRow[]): Promise<StatementPlan> {
  requireCan(userId, "finance", "read");
  if (rows.length === 0) return { fresh: [], alreadyLogged: [], alreadySuggested: [] };
  const earliest = rows.reduce((min, row) => (row.dateKey < min ? row.dateKey : min), rows[0]!.dateKey);
  const since = new Date(`${earliest}T00:00:00`);
  since.setDate(since.getDate() - STATEMENT_MATCH_DAYS - 1);
  const [transactions, open] = await Promise.all([
    listTransactions(userId, { since, limit: 2000 }),
    listOpenPurchaseSuggestions(userId),
  ]);
  const logged = transactions
    .filter((t) => t.amount < 0)
    .map((t) => ({ amountCents: -t.amount, dateKey: localDateKey(t.date) }));
  return planStatementSuggestions(rows, logged, open);
}

/**
 * A statement drop: suggest every row that is not already logged or waiting.
 * Writes suggestion events only. Returns the plan plus the new ids.
 */
export async function suggestPurchases(
  userId: string,
  rows: StatementRow[],
): Promise<{ plan: StatementPlan; ids: string[] }> {
  requireCan(userId, "finance", "write");
  const plan = await planPurchaseSuggestions(userId, rows);
  const ids: string[] = [];
  for (const row of plan.fresh) ids.push(await suggestPurchase(userId, row));
  return { plan, ids };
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
