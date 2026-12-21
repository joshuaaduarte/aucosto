// The day as one strip: every waking minute is either tracked time, something
// a device saw (at the Mac, out at a place, on a watched phone app) or
// unknown. The headline is the share of the waking day accounted for; the
// rows under it are what one tap can turn into tracked time.
//
// Tracked time always wins a minute. Device evidence fills what's left, in
// the order Mac, place, phone. Home is not a place here: being home says
// nothing about what you did.
//
// Pure: no DB. Tested in tests/day-ledger.test.ts.

export type LedgerKind = "tracked" | "mac" | "place" | "phone" | "unknown";

export type LedgerSource = {
  kind: Exclude<LedgerKind, "unknown">;
  label: string;
  /** Tracked time: its category (colour). */
  category?: string | null;
  start: Date;
  end: Date;
};

export type LedgerSegment = {
  kind: LedgerKind;
  label: string;
  category: string | null;
  start: Date;
  end: Date;
  minutes: number;
};

export type DayLedger = {
  from: Date;
  to: Date;
  awakeMinutes: number;
  segments: LedgerSegment[];
  minutes: Record<LedgerKind, number>;
  /** Tracked + seen by a device, as a share of the waking day (0 to 100). */
  accountedPct: number;
  /** Tracked alone, as a share of the waking day. */
  trackedPct: number;
  /** Device evidence nothing tracked covers: one tap logs it. Longest first. */
  drafts: LedgerSegment[];
  /** Stretches nothing knows about. Longest first. */
  gaps: LedgerSegment[];
};

const MINUTE = 60_000;
const PRIORITY: Record<Exclude<LedgerKind, "unknown">, number> = { tracked: 4, mac: 3, place: 2, phone: 1 };

/** Evidence shorter than this isn't offered as a row. */
export const LEDGER_DRAFT_MIN_MINUTES = 15;
/** An unknown stretch shorter than this isn't worth asking about. */
export const LEDGER_GAP_MIN_MINUTES = 20;
/** Slivers this short between two pieces of the same thing are swallowed. */
const SLIVER_MS = 2 * MINUTE;

/**
 * Build the strip for the waking window [from, to). Sources may overlap and
 * run outside the window.
 */
export function buildDayLedger(input: { from: Date; to: Date; sources: LedgerSource[] }): DayLedger {
  const lo = input.from.getTime();
  const hi = Math.max(lo, input.to.getTime());
  const sources = input.sources
    .map((source) => ({ ...source, s: Math.max(lo, source.start.getTime()), e: Math.min(hi, source.end.getTime()) }))
    .filter((source) => source.e > source.s);

  const cuts = [...new Set([lo, hi, ...sources.flatMap((source) => [source.s, source.e])])].sort((a, b) => a - b);
  type Piece = { kind: LedgerKind; label: string; category: string | null; start: number; end: number };
  const pieces: Piece[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const start = cuts[i]!;
    const end = cuts[i + 1]!;
    let best: (typeof sources)[number] | null = null;
    for (const source of sources) {
      if (source.s > start || source.e < end) continue;
      if (
        !best ||
        PRIORITY[source.kind] > PRIORITY[best.kind] ||
        // Same kind: the one that started later is what you switched to.
        (PRIORITY[source.kind] === PRIORITY[best.kind] && source.start.getTime() > best.start.getTime())
      ) {
        best = source;
      }
    }
    const piece: Piece = best
      ? { kind: best.kind, label: best.label, category: best.category ?? null, start, end }
      : { kind: "unknown", label: "Unknown", category: null, start, end };
    const last = pieces[pieces.length - 1];
    if (last && last.kind === piece.kind && last.label === piece.label) last.end = end;
    else pieces.push(piece);
  }
  // A two-minute hole between two halves of the same thing is noise.
  const joined: Piece[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    const prev = joined[joined.length - 1];
    const next = pieces[i + 1];
    if (
      prev &&
      next &&
      piece.kind !== "tracked" &&
      piece.end - piece.start <= SLIVER_MS &&
      prev.kind === next.kind &&
      prev.label === next.label
    ) {
      prev.end = next.end;
      i += 1;
      continue;
    }
    joined.push({ ...piece });
  }

  const segments: LedgerSegment[] = joined.map((piece) => ({
    kind: piece.kind,
    label: piece.label,
    category: piece.category,
    start: new Date(piece.start),
    end: new Date(piece.end),
    minutes: Math.round((piece.end - piece.start) / MINUTE),
  }));
  const minutes: Record<LedgerKind, number> = { tracked: 0, mac: 0, place: 0, phone: 0, unknown: 0 };
  for (const piece of joined) minutes[piece.kind] += (piece.end - piece.start) / MINUTE;
  for (const key of Object.keys(minutes) as LedgerKind[]) minutes[key] = Math.round(minutes[key]);
  const awakeMinutes = Math.round((hi - lo) / MINUTE);
  const share = (value: number) => (awakeMinutes > 0 ? Math.min(100, Math.round((value / awakeMinutes) * 100)) : 0);
  const longestFirst = (a: LedgerSegment, b: LedgerSegment) => b.minutes - a.minutes;
  return {
    from: new Date(lo),
    to: new Date(hi),
    awakeMinutes,
    segments,
    minutes,
    accountedPct: share(awakeMinutes - minutes.unknown),
    trackedPct: share(minutes.tracked),
    drafts: segments
      .filter((segment) => (segment.kind === "mac" || segment.kind === "place") && segment.minutes >= LEDGER_DRAFT_MIN_MINUTES)
      .sort(longestFirst),
    gaps: segments.filter((segment) => segment.kind === "unknown" && segment.minutes >= LEDGER_GAP_MIN_MINUTES).sort(longestFirst),
  };
}

/**
 * When the waking day starts: the wake you logged, else the end of last
 * night's sleep (logged or estimated), else the first thing anything saw
 * today. Null when nothing is known yet.
 */
export function wakingStart(input: {
  dayStart: Date;
  wake: Date | null;
  sleepEnd: Date | null;
  sources: Pick<LedgerSource, "start" | "end">[];
}): Date | null {
  const day = input.dayStart.getTime();
  for (const candidate of [input.wake, input.sleepEnd]) {
    if (candidate && candidate.getTime() >= day) return candidate;
  }
  // Nothing before 4 AM counts as the start of a day: that's last night.
  const floor = day + 4 * 60 * MINUTE;
  const first = input.sources
    .filter((source) => source.end.getTime() > floor)
    .map((source) => Math.max(floor, source.start.getTime()))
    .sort((a, b) => a - b)[0];
  return first === undefined ? null : new Date(first);
}

const words = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 && m > 0 ? `${h}h ${m}m` : h > 0 ? `${h}h` : `${m}m`;
};

/** "62% of today accounted for · 3h 10m unknown" */
export function ledgerHeadline(
  ledger: Pick<DayLedger, "accountedPct" | "minutes" | "awakeMinutes">,
  dayWord = "today",
): string {
  if (ledger.awakeMinutes <= 0) return "Nothing to show yet";
  const unknown = ledger.minutes.unknown;
  return unknown > 0
    ? `${ledger.accountedPct}% of ${dayWord} accounted for · ${words(unknown)} unknown`
    : `All of ${dayWord} accounted for`;
}

export { words as ledgerDuration };
