// Assistant action executor — money. Agents cannot write transactions.
// `suggest_purchase` only records a suggestion that waits in Money → "Needs
// you" until a person approves or dismisses it.

import "server-only";
import { localDateKey, suggestionAmountCents } from "@/lib/finance-suggestions";
import { resolveFinanceScopeUserId } from "@/lib/household";
import { formatUSDFromCents } from "@/lib/money";
import { suggestPurchase } from "@/lib/services/finance";
import { SuggestPurchaseInput } from "./schemas";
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
