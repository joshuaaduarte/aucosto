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
  /** Where it came from: "gift-list" when a person marked a gift bought; null = an agent. */
  source: string | null;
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
      source: typeof meta.source === "string" && meta.source ? meta.source : null,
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

// ── Statement drop: many suggestions at once ────────────────────────────────

/** Most rows one statement drop may carry. */
export const MAX_STATEMENT_ROWS = 60;
/** A logged entry this many days either side of a row counts as the same purchase. */
export const STATEMENT_MATCH_DAYS = 3;
/** From this many open suggestions, Needs you folds them into one group. */
export const SUGGESTION_GROUP_MIN = 4;

export type StatementRow = {
  amountCents: number;
  description: string;
  category: string | null;
  dateKey: string;
};

export type StatementPlan = {
  /** Rows worth suggesting. */
  fresh: StatementRow[];
  /** Rows that match money already logged. */
  alreadyLogged: StatementRow[];
  /** Rows already waiting as a suggestion. */
  alreadySuggested: StatementRow[];
};

function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

/**
 * Sort a statement's rows into "new", "already logged" and "already
 * suggested". Each logged entry or open suggestion can absorb one row only,
 * so two coffees on the same day stay two purchases.
 */
export function planStatementSuggestions(
  rows: StatementRow[],
  logged: Array<{ amountCents: number; dateKey: string }>,
  open: Array<{ amountCents: number; dateKey: string }>,
): StatementPlan {
  const loggedLeft = logged.map((entry) => ({ ...entry, day: dayNumber(entry.dateKey), used: false }));
  const openLeft = open.map((entry) => ({ ...entry, used: false }));
  const plan: StatementPlan = { fresh: [], alreadyLogged: [], alreadySuggested: [] };
  for (const row of rows) {
    const day = dayNumber(row.dateKey);
    // Nearest date wins, so a weekly charge pairs with the right week.
    let best: (typeof loggedLeft)[number] | null = null;
    for (const entry of loggedLeft) {
      if (entry.used || entry.amountCents !== row.amountCents) continue;
      const gap = Math.abs(entry.day - day);
      if (gap > STATEMENT_MATCH_DAYS) continue;
      if (!best || gap < Math.abs(best.day - day)) best = entry;
    }
    if (best) {
      best.used = true;
      plan.alreadyLogged.push(row);
      continue;
    }
    const waiting = openLeft.find(
      (entry) => !entry.used && entry.amountCents === row.amountCents && entry.dateKey === row.dateKey,
    );
    if (waiting) {
      waiting.used = true;
      plan.alreadySuggested.push(row);
      continue;
    }
    plan.fresh.push(row);
  }
  return plan;
}

/** "12 new, 5 already logged, 1 already waiting". */
export function statementPlanText(plan: StatementPlan): string {
  const parts = [`${plan.fresh.length} new`];
  if (plan.alreadyLogged.length) parts.push(`${plan.alreadyLogged.length} already logged`);
  if (plan.alreadySuggested.length) parts.push(`${plan.alreadySuggested.length} already waiting`);
  return parts.join(", ");
}
