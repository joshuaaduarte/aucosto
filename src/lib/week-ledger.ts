// Where a whole week went: the day strips (src/lib/day-ledger.ts) of several
// days added up. Tracked time alone misses the biggest items (an evening on
// Instagram, an afternoon at the Mac), so this counts what the devices saw
// too, and says plainly how much is still unknown.
//
// Every minute counts once, by the strip's own order: phone use during
// tracked time belongs to the tracked thing.
//
// Pure: no DB. Tested in tests/week-ledger.test.ts.

import { ledgerDuration, type DayLedger, type LedgerKind } from "@/lib/day-ledger";

export type WeekLedgerDay = {
  /** Local YYYY-MM-DD. */
  key: string;
  awakeMinutes: number;
  minutes: Record<LedgerKind, number>;
  accountedPct: number;
};

export type WeekLedgerItem = {
  key: string;
  kind: Exclude<LedgerKind, "unknown">;
  label: string;
  /** Tracked time: its category, for the colour. */
  category: string | null;
  minutes: number;
};

export type WeekLedger = {
  /** Days something is known about, oldest first. */
  days: WeekLedgerDay[];
  awakeMinutes: number;
  minutes: Record<LedgerKind, number>;
  accountedPct: number;
  /** What the known time went to, longest first. */
  items: WeekLedgerItem[];
};

const KINDS: LedgerKind[] = ["tracked", "mac", "place", "phone", "unknown"];
const zero = (): Record<LedgerKind, number> => ({ tracked: 0, mac: 0, place: 0, phone: 0, unknown: 0 });
const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

type DayInput = { key: string; ledger: Pick<DayLedger, "awakeMinutes" | "minutes" | "accountedPct" | "segments"> | null };

/** The name a piece of time is added up under: a category, an app, a place, or the Mac. */
function itemOf(segment: DayLedger["segments"][number]): Omit<WeekLedgerItem, "minutes"> | null {
  if (segment.kind === "unknown") return null;
  // Which app was in front changes all day; as a week it is one thing.
  if (segment.kind === "mac") return { key: "mac", kind: "mac", label: "On the Mac", category: null };
  if (segment.kind === "tracked" && segment.category) {
    return { key: `tracked:${segment.category.trim().toLowerCase()}`, kind: "tracked", label: segment.category.trim(), category: segment.category };
  }
  // "Dash: PR reviews" and "Dash (evening)" are both Dash.
  const name = segment.kind === "tracked" ? segment.label.replace(/\s*\([^)]*\)/g, "").split(":")[0]!.trim() || segment.label : segment.label;
  return { key: `${segment.kind}:${name.trim().toLowerCase()}`, kind: segment.kind, label: name.trim(), category: null };
}

/** Add up the days. A day nothing is known about is left out, not counted as unknown. */
export function buildWeekLedger(input: DayInput[]): WeekLedger {
  const days: WeekLedgerDay[] = [];
  const minutes = zero();
  const items = new Map<string, WeekLedgerItem>();
  for (const { key, ledger } of input) {
    if (!ledger || ledger.awakeMinutes <= 0) continue;
    days.push({ key, awakeMinutes: ledger.awakeMinutes, minutes: { ...ledger.minutes }, accountedPct: ledger.accountedPct });
    for (const kind of KINDS) minutes[kind] += ledger.minutes[kind];
    for (const segment of ledger.segments) {
      const item = itemOf(segment);
      if (!item) continue;
      const known = items.get(item.key);
      if (known) known.minutes += segment.minutes;
      else items.set(item.key, { ...item, minutes: segment.minutes });
    }
  }
  const awakeMinutes = days.reduce((sum, day) => sum + day.awakeMinutes, 0);
  return {
    days,
    awakeMinutes,
    minutes,
    accountedPct: share(awakeMinutes - minutes.unknown, awakeMinutes),
    items: [...items.values()].filter((item) => item.minutes > 0).sort((a, b) => b.minutes - a.minutes),
  };
}

/** "62% accounted for · 38h unknown" */
export function weekLedgerHeadline(week: WeekLedger): string {
  if (week.awakeMinutes <= 0) return "Nothing recorded yet";
  return week.minutes.unknown > 0
    ? `${week.accountedPct}% accounted for · ${ledgerDuration(week.minutes.unknown)} unknown`
    : "All of it accounted for";
}

/** "Up from 48% the week before". Null without at least 3 known days on both sides. */
export function weekLedgerChange(week: WeekLedger, before: WeekLedger): string | null {
  if (week.days.length < 3 || before.days.length < 3) return null;
  if (week.accountedPct === before.accountedPct) return `Same as the week before`;
  return `${week.accountedPct > before.accountedPct ? "Up" : "Down"} from ${before.accountedPct}% the week before`;
}

/** The `count` local days ending with `last`, oldest first. */
export function daysEnding(last: Date, count: number): Date[] {
  return Array.from({ length: count }, (_, i) => new Date(last.getFullYear(), last.getMonth(), last.getDate() - (count - 1 - i)));
}
