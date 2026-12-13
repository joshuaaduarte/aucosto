import Link from "next/link";
import type { PhoneDaySummary } from "@/lib/app-usage";
import { fmtMinutes, usualPhrase, type PhoneHeadline } from "@/lib/phone-nudges";

// "Phone today" near the top of Today: the app that ate the most of the day,
// how often it was opened, and how that compares with a usual day by now.
// Plain facts, no lecture (Josh asked for it blunt). Only on days the phone
// reported app use. The detail (every app, the week, the toggles) is on Time.

export function PhoneTodayLine({
  headline,
  summary,
}: {
  headline: PhoneHeadline | null;
  summary: PhoneDaySummary | null;
}) {
  if (!headline || headline.totalMinutes <= 0) return null;
  const usual = usualPhrase(headline.minutes, headline.usualMinutes);
  const over = headline.usualMinutes !== null && headline.usualMinutes >= 5 && headline.minutes / headline.usualMinutes >= 1.3;
  const rest = [
    headline.totalMinutes > headline.minutes ? `${fmtMinutes(headline.totalMinutes)} in all apps` : null,
    summary && summary.duringTrackedMinutes > 0 ? `${fmtMinutes(summary.duringTrackedMinutes)} while a timer ran` : null,
    headline.pausesShown > 0 ? `skipped ${headline.pausesSkipped} of ${headline.pausesShown} at the pause` : null,
  ].filter(Boolean);
  return (
    <Link
      id="phone-today"
      href="/app/time#phone"
      data-testid="phone-today-line"
      className="fade-in-delay-1 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5"
      style={{ background: "var(--bg-page)", borderColor: over ? "var(--accent-strong)" : "var(--border-faint)" }}
    >
      <span className="min-w-0 space-y-0.5">
        <span className="block text-[0.9375rem]" style={{ color: "var(--text)" }}>
          <span style={{ color: "var(--text-muted)" }}>Phone: </span>
          <span className="font-semibold">{headline.app}</span>{" "}
          <span className="font-semibold tabular">{fmtMinutes(headline.minutes)}</span>
          {headline.opens > 0 ? (
            <>
              {" · opened "}
              <span className="font-semibold tabular">{headline.opens}×</span>
            </>
          ) : null}
          {usual ? (
            <>
              {" · "}
              <span style={{ color: over ? "var(--accent-strong)" : "var(--text-muted)" }}>{usual}</span>
            </>
          ) : null}
        </span>
        {rest.length > 0 ? (
          <span className="block text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
            {rest.join(" · ")}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
        →
      </span>
    </Link>
  );
}
