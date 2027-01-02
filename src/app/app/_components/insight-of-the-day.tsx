import Link from "@/components/app-link";
import type { DailyInsight } from "@/lib/insights";

// One rotating data-backed observation between the focus hero and the stat
// tiles. Renders nothing while the data is still too sparse to say
// anything meaningful.

export function InsightOfTheDayCard({
  insight,
  variant = "card",
}: {
  insight: DailyInsight | null;
  /** "footer": a quiet last line inside Today's "For you" card. */
  variant?: "card" | "footer";
}) {
  // Nothing worth saying yet: stay out of the way.
  if (!insight) return null;
  return (
    <Link
      href={insight.href}
      className={
        variant === "footer"
          ? "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-bg-hover"
          : "fade-in-delay-1 flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors hover:bg-bg-hover"
      }
      style={
        variant === "footer"
          ? undefined
          : { borderColor: "var(--border-faint)", background: "var(--bg-page)" }
      }
      data-testid="insight-of-the-day"
    >
      <span
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
        style={{ background: "var(--bg-tint)", color: "#8b5cf6" }}
        aria-hidden
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.5 11.5 5 7l2.5 2L11.5 3" />
          <path d="M8.5 3h3v3" />
        </svg>
      </span>
      <span className="min-w-0">
        <span
          className="block text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          Insight of the day
        </span>
        <span
          className="mt-0.5 block text-[0.875rem] font-medium leading-snug"
          style={{ color: "var(--text)" }}
        >
          {insight.text}
        </span>
      </span>
    </Link>
  );
}
