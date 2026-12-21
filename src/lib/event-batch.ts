// Planning for reads of the event log that happen at the same moment. Today
// asks "events of this type since then" dozens of times in one render; asking
// one by one costs a database trip each. These pure rules decide which asks
// can share: an ask that another one already covers takes its rows from there,
// and the rest go out together (src/lib/services/events.ts).

export type EventAsk = { type: string; since: Date; limit: number };

/** Does `wide` read every row `narrow` would? Same type, starts no later, keeps no fewer. */
export function covers(wide: EventAsk, narrow: EventAsk): boolean {
  return (
    wide.type === narrow.type &&
    wide.since.getTime() <= narrow.since.getTime() &&
    wide.limit >= narrow.limit
  );
}

/**
 * The asks that really need reading, and for each original ask the index of
 * the read that answers it.
 */
export function planEventReads(asks: EventAsk[]): { reads: EventAsk[]; answeredBy: number[] } {
  const reads: EventAsk[] = [];
  // Widest first, so a covering read is always in place before what it covers.
  const order = asks
    .map((_, index) => index)
    .sort((a, b) => asks[a]!.since.getTime() - asks[b]!.since.getTime() || asks[b]!.limit - asks[a]!.limit);
  const answeredBy = new Array<number>(asks.length).fill(-1);
  for (const index of order) {
    const ask = asks[index]!;
    let read = reads.findIndex((candidate) => covers(candidate, ask));
    if (read === -1) read = reads.push(ask) - 1;
    answeredBy[index] = read;
  }
  return { reads, answeredBy };
}

/** The rows one ask wanted, out of a covering read's rows (newest first). */
export function rowsForAsk<T extends { at: Date }>(rows: T[], ask: EventAsk): T[] {
  const since = ask.since.getTime();
  return rows.filter((row) => row.at.getTime() >= since).slice(0, ask.limit);
}
