// The line under a quote. Its own small file so client components can use it
// without pulling the whole quote list into their bundle.

import type { ActionQuote } from "@/lib/action-quotes";

// Sayings and scripture name themselves; they aren't a claim about a person.
const NOT_A_PERSON = /proverb|maxim|poster|\d+:\d+/i;

/** "Seneca, Letters to Lucilius", or "Credited to Seneca" when no source is recorded. */
export function quoteCredit(quote: ActionQuote): string {
  if (quote.source) return `${quote.by}, ${quote.source}`;
  return NOT_A_PERSON.test(quote.by) ? quote.by : `Credited to ${quote.by}`;
}
