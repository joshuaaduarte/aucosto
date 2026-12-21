// One quote with its credit (lines in src/lib/action-quotes.ts). Quiet on
// purpose: an italic line and a faint name under it, never a card of its own.

// Type-only import: the quote list stays out of client bundles that use this.
import type { ActionQuote } from "@/lib/action-quotes";
import { quoteCredit } from "@/lib/quote-credit";

export type QuoteProps = {
  quote: ActionQuote;
  align?: "left" | "center";
  className?: string;
  testId?: string;
};

export function Quote({ quote, align = "left", className, testId = "action-quote" }: QuoteProps) {
  return (
    <figure
      className={`${align === "center" ? "text-center" : "text-left"} ${className ?? ""}`}
      data-testid={testId}
    >
      <blockquote className="text-[0.875rem] italic leading-snug" style={{ color: "var(--text)" }}>
        &ldquo;{quote.text}&rdquo;
      </blockquote>
      <figcaption className="mt-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        {quoteCredit(quote)}
      </figcaption>
    </figure>
  );
}
