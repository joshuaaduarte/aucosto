// Gift lists for an occasion ("Texas Christmas 2026"): who gets what, what it
// costs, what's bought, against a budget. Stored in the event log, no table:
// every save of a gift is one "rolodex.gift_saved" event carrying the gift's
// whole (small) state, and the newest event per gift wins. Budgets are
// "rolodex.gift_budget_set" events keyed by occasion. Pure; tested in
// tests/rolodex-gifts.test.ts.

export const GIFT_SAVED_EVENT = "rolodex.gift_saved";
export const GIFT_BUDGET_EVENT = "rolodex.gift_budget_set";

export const GIFT_STATUSES = ["idea", "bought"] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];

export type Gift = {
  id: string;
  occasion: string;
  occasionKey: string;
  personId: string;
  personName: string;
  idea: string;
  priceCents: number | null;
  status: GiftStatus;
  savedAt: Date;
};

export type GiftEventMeta = {
  occasion: string;
  personId: string;
  personName: string;
  idea: string;
  priceCents: number | null;
  status: GiftStatus;
  removed?: boolean;
};

type LogEvent = { refId: string | null; meta: unknown; at: Date };

/** The key an occasion is grouped by: case and spacing don't split a list. */
export function occasionKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function cleanOccasion(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, 80);
}

function newestPerRef(events: LogEvent[]): Map<string, LogEvent> {
  const newest = new Map<string, LogEvent>();
  for (const event of events) {
    if (!event.refId) continue;
    const seen = newest.get(event.refId);
    if (!seen || event.at > seen.at) newest.set(event.refId, event);
  }
  return newest;
}

function isGiftMeta(meta: unknown): meta is GiftEventMeta {
  const m = meta as Partial<GiftEventMeta> | null;
  return (
    !!m &&
    typeof m.occasion === "string" &&
    typeof m.personId === "string" &&
    typeof m.idea === "string" &&
    (m.status === "idea" || m.status === "bought")
  );
}

/** Current gifts (removed ones dropped), in the order they were added. */
export function giftsFromEvents(events: LogEvent[]): Gift[] {
  // First save per gift, so marking one bought doesn't move it down the list.
  const addedAt = new Map<string, number>();
  for (const event of events) {
    if (!event.refId) continue;
    const t = event.at.getTime();
    const seen = addedAt.get(event.refId);
    if (seen === undefined || t < seen) addedAt.set(event.refId, t);
  }
  const out: Gift[] = [];
  for (const [id, event] of newestPerRef(events)) {
    if (!isGiftMeta(event.meta) || event.meta.removed) continue;
    const meta = event.meta;
    out.push({
      id,
      occasion: meta.occasion,
      occasionKey: occasionKey(meta.occasion),
      personId: meta.personId,
      personName: meta.personName ?? "",
      idea: meta.idea,
      priceCents: typeof meta.priceCents === "number" ? meta.priceCents : null,
      status: meta.status,
      savedAt: event.at,
    });
  }
  return out.sort((a, b) => (addedAt.get(a.id) ?? 0) - (addedAt.get(b.id) ?? 0));
}

/** Budget in cents per occasion key (null/0 clears it). */
export function budgetsFromEvents(events: LogEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [key, event] of newestPerRef(events)) {
    const cents = (event.meta as { budgetCents?: unknown } | null)?.budgetCents;
    if (typeof cents === "number" && cents > 0) out.set(key, Math.round(cents));
  }
  return out;
}

export type OccasionSummary = {
  key: string;
  name: string;
  budgetCents: number | null;
  /** Every priced gift, bought or not. */
  plannedCents: number;
  boughtCents: number;
  giftCount: number;
  boughtCount: number;
  people: Array<{ personId: string; personName: string; gifts: Gift[] }>;
  lastActivity: Date;
};

/** Occasions with their gifts grouped by person, most recently touched first. */
export function summarizeOccasions(gifts: Gift[], budgets: Map<string, number>): OccasionSummary[] {
  const byKey = new Map<string, OccasionSummary>();
  for (const gift of gifts) {
    let occasion = byKey.get(gift.occasionKey);
    if (!occasion) {
      occasion = {
        key: gift.occasionKey,
        name: gift.occasion,
        budgetCents: budgets.get(gift.occasionKey) ?? null,
        plannedCents: 0,
        boughtCents: 0,
        giftCount: 0,
        boughtCount: 0,
        people: [],
        lastActivity: gift.savedAt,
      };
      byKey.set(gift.occasionKey, occasion);
    }
    occasion.giftCount += 1;
    occasion.plannedCents += gift.priceCents ?? 0;
    if (gift.status === "bought") {
      occasion.boughtCount += 1;
      occasion.boughtCents += gift.priceCents ?? 0;
    }
    if (gift.savedAt > occasion.lastActivity) occasion.lastActivity = gift.savedAt;
    let person = occasion.people.find((p) => p.personId === gift.personId);
    if (!person) {
      person = { personId: gift.personId, personName: gift.personName, gifts: [] };
      occasion.people.push(person);
    }
    person.gifts.push(gift);
  }
  return [...byKey.values()].sort((a, b) => b.lastActivity.getTime() - a.lastActivity.getTime());
}

/** Gifts on any list per person (for the birthday line on the hub). */
export function giftCountsByPerson(gifts: Gift[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const gift of gifts) out.set(gift.personId, (out.get(gift.personId) ?? 0) + 1);
  return out;
}

/** "$120 of $300 · 2 of 5 bought". */
export function budgetLine(occasion: OccasionSummary): string {
  const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0 })}`;
  const money = occasion.budgetCents
    ? `${dollars(occasion.plannedCents)} of ${dollars(occasion.budgetCents)} planned`
    : occasion.plannedCents > 0
      ? `${dollars(occasion.plannedCents)} planned`
      : "No prices yet";
  return `${money} · ${occasion.boughtCount} of ${occasion.giftCount} bought`;
}

/** Dollars typed by a person ("25", "$19.99") to cents, or null. */
export function parsePriceCents(input: string | null | undefined): number | null {
  if (!input) return null;
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 && cents <= 10_000_000 ? cents : null;
}
