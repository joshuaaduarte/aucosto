// Suggested purchases — money an agent (Claude) heard about and proposes to
// log. A suggestion is NOT a transaction: it lives in the event log and only
// becomes a real entry when a person approves it in Money → "Needs you".
// Nothing here touches balances, budgets or pace until then.
//
// Pure helpers; tested in tests/finance-suggestions.test.ts.

export const PURCHASE_SUGGESTED_EVENT = "finance.purchase_suggested";
export const PURCHASE_SUGGESTION_APPROVED_EVENT = "finance.purchase_suggestion_approved";
export const PURCHASE_SUGGESTION_DISMISSED_EVENT = "finance.purchase_suggestion_dismissed";

/** Suggestions older than this quietly drop off the list. */
export const SUGGESTION_WINDOW_DAYS = 30;

export type PurchaseSuggestion = {
  id: string;
  amountCents: number;
  description: string;
  category: string | null;
  /** Local day the purchase happened, YYYY-MM-DD. */
  dateKey: string;
  suggestedAt: Date;
};

type EventLike = { refId: string | null; meta: unknown; at: Date };

function metaOf(event: EventLike): Record<string, unknown> {
  return typeof event.meta === "object" && event.meta !== null
    ? (event.meta as Record<string, unknown>)
    : {};
}

/** Suggestions nobody has approved or dismissed yet, newest first. */
export function openPurchaseSuggestions(
  suggested: EventLike[],
  answered: EventLike[],
): PurchaseSuggestion[] {
  const done = new Set(answered.map((event) => event.refId).filter(Boolean));
  const seen = new Set<string>();
  const out: PurchaseSuggestion[] = [];
  for (const event of suggested) {
    const id = event.refId;
    if (!id || done.has(id) || seen.has(id)) continue;
    seen.add(id);
    const meta = metaOf(event);
    const amountCents = Number(meta.amountCents);
    const dateKey = typeof meta.dateKey === "string" ? meta.dateKey : "";
    if (!Number.isInteger(amountCents) || amountCents <= 0) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    out.push({
      id,
      amountCents,
      description: typeof meta.description === "string" && meta.description ? meta.description : "Spending",
      category: typeof meta.category === "string" && meta.category ? meta.category : null,
      dateKey,
      suggestedAt: event.at,
    });
  }
  out.sort((a, b) => b.suggestedAt.getTime() - a.suggestedAt.getTime());
  return out;
}

/** Dollars (number or "12.50") → positive integer cents, or null. */
export function suggestionAmountCents(amount: number | string): number | null {
  const value = typeof amount === "number" ? amount : Number(String(amount).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(value)) return null;
  const cents = Math.round(Math.abs(value) * 100);
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

/** Local YYYY-MM-DD for a date. */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
