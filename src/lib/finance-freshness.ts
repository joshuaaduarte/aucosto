// "How old is what Money is showing?" The app only knows what was typed,
// logged or imported, so a quiet stretch looks exactly like not spending: the
// pace card would say "$400 left this week" in green when nothing has been
// logged for a month. These rules decide when to say so.
// Pure; tested in tests/finance-freshness.test.ts.

import { MONEY_STALE_DAYS, daysSince } from "./data-freshness";

/** Balances and entries this old: say every figure is "as of" that day. */
export const NUMBERS_STALE_DAYS = 14;

const DAILY_KINDS = new Set(["checking", "savings", "cash", "credit_card"]);

export type MoneyFreshness = {
  /** Newest day any entry covers (logged or imported); null = none. */
  lastEntryAt: Date | null;
  /** Nothing logged or imported for long enough that spending is unknown. */
  spendingUnknown: boolean;
  /** Set when balances AND entries are old: the day the figures are from. */
  staleAsOf: Date | null;
  staleDays: number;
};

export function moneyFreshness(input: {
  accounts: Array<{ kind: string; balanceUpdatedAt: Date }>;
  history: Array<{ date: Date }>;
  now: Date;
}): MoneyFreshness {
  const { now } = input;
  // An entry dated ahead says nothing about the days before it.
  const lastEntryAt = newest(input.history.map((t) => t.date).filter((d) => d <= now));
  const daily = input.accounts.filter((a) => DAILY_KINDS.has(a.kind));
  const lastBalanceAt = newest((daily.length ? daily : input.accounts).map((a) => a.balanceUpdatedAt));
  const asOf = newest([lastEntryAt, lastBalanceAt].filter((d): d is Date => d !== null));
  const staleDays = asOf ? daysSince(asOf, now) : 0;
  return {
    lastEntryAt,
    spendingUnknown: !lastEntryAt || daysSince(lastEntryAt, now) >= MONEY_STALE_DAYS,
    staleAsOf: input.accounts.length > 0 && staleDays >= NUMBERS_STALE_DAYS ? asOf : null,
    staleDays,
  };
}

function newest(dates: Date[]): Date | null {
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
}

/** "Nov 3" (with the year when it isn't this one). */
export function shortDay(date: Date, now: Date): string {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

/** "Nothing logged since Nov 3", or null while entries are recent. */
export function spendingGapLabel(freshness: MoneyFreshness, now: Date): string | null {
  if (!freshness.spendingUnknown) return null;
  return freshness.lastEntryAt ? `Nothing logged since ${shortDay(freshness.lastEntryAt, now)}` : "Nothing logged yet";
}
