// Assistant action executor — money. Agents cannot write transactions.
// `suggest_purchase` only records a suggestion that waits in Money → "Needs
// you" until a person approves or dismisses it.

import "server-only";
import {
  localDateKey,
  statementPlanText,
  suggestionAmountCents,
  type StatementRow,
} from "@/lib/finance-suggestions";
import { resolveFinanceScopeUserId } from "@/lib/household";
import { formatUSDFromCents } from "@/lib/money";
import { planPurchaseSuggestions, suggestPurchase, suggestPurchases } from "@/lib/services/finance";
import { SuggestPurchaseInput, SuggestPurchasesInput } from "./schemas";
import { err, parseLocalDateTimeStrict, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

export async function previewSuggestPurchase(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SuggestPurchaseInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { amount, description, category, date } = parsed.data;
  const amountCents = suggestionAmountCents(amount);
  if (amountCents === null) return err("amount must be a positive dollar amount, e.g. 42.10");

  const today = localDateKey(new Date());
  let dateKey = today;
  if (date) {
    const at = parseLocalDateTimeStrict(date, "12:00");
    if (!at.ok) return err(at.error);
    if (date > today) return err(`"${date}" is in the future`);
    dateKey = date;
  }
  return {
    ok: true,
    previewText: `Suggest a purchase: ${formatUSDFromCents(amountCents)} at ${description.trim()} (${dateKey}). Waits for approval in the app.`,
    normalizedInput: {
      amountCents,
      description: description.trim(),
      category: category?.trim() || null,
      dateKey,
    },
    warnings: [],
  };
}

export async function executeSuggestPurchase(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const scopeUserId = await resolveFinanceScopeUserId(userId);
  const id = await suggestPurchase(scopeUserId, {
    amountCents: Number(n.amountCents),
    description: String(n.description),
    category: n.category ? String(n.category) : null,
    dateKey: String(n.dateKey),
  });
  return {
    ok: true,
    recordId: id,
    recordType: "PurchaseSuggestion",
    summary: `Suggested ${formatUSDFromCents(Number(n.amountCents))} at ${n.description} (waiting for your OK in Money)`,
  };
}

/** A statement drop: many suggestions at once, minus what is already logged. */
export async function previewSuggestPurchases(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SuggestPurchasesInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const today = localDateKey(new Date());
  const rows: StatementRow[] = [];
  for (const [index, p] of parsed.data.purchases.entries()) {
    const label = `purchases[${index}]`;
    const amountCents = suggestionAmountCents(p.amount);
    if (amountCents === null) return err(`${label}: amount must be a positive dollar amount, e.g. 42.10`);
    const at = parseLocalDateTimeStrict(p.date, "12:00");
    if (!at.ok) return err(`${label}: ${at.error}`);
    if (p.date > today) return err(`${label}: "${p.date}" is in the future`);
    rows.push({
      amountCents,
      description: p.description.trim(),
      category: p.category?.trim() || null,
      dateKey: p.date,
    });
  }
  const scopeUserId = await resolveFinanceScopeUserId(userId);
  const plan = await planPurchaseSuggestions(scopeUserId, rows);
  const total = plan.fresh.reduce((sum, row) => sum + row.amountCents, 0);
  const source = parsed.data.source?.trim() || null;
  return {
    ok: true,
    previewText: `Suggest ${plan.fresh.length} of ${rows.length} purchases${source ? ` from ${source}` : ""} (${statementPlanText(plan)}; ${formatUSDFromCents(total)} new). They wait for approval in the app.`,
    normalizedInput: { source, purchases: rows },
    warnings:
      plan.fresh.length === 0 ? ["Every row is already logged or already waiting; nothing would be added."] : [],
  };
}

export async function executeSuggestPurchases(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const scopeUserId = await resolveFinanceScopeUserId(userId);
  const rows = (n.purchases as StatementRow[]).map((row) => ({
    amountCents: Number(row.amountCents),
    description: String(row.description),
    category: row.category ? String(row.category) : null,
    dateKey: String(row.dateKey),
  }));
  const { plan, ids } = await suggestPurchases(scopeUserId, rows);
  const total = plan.fresh.reduce((sum, row) => sum + row.amountCents, 0);
  return {
    ok: true,
    recordId: ids[0] ?? null,
    recordType: "PurchaseSuggestion",
    summary:
      ids.length === 0
        ? `Nothing new${n.source ? ` in ${n.source}` : ""} (${statementPlanText(plan)})`
        : `Suggested ${ids.length} ${ids.length === 1 ? "purchase" : "purchases"}${n.source ? ` from ${n.source}` : ""}, ${formatUSDFromCents(total)} (${statementPlanText(plan)}; waiting for your OK in Money)`,
  };
}
