// "Phone today": app time from the iPhone's Shortcuts automations, and how
// much of it happened while a timer was running. The second number is the
// point: tracked time with Instagram open is time that wasn't really focus.

import Link from "next/link";
import type { PhoneDaySummary } from "@/lib/app-usage";
import { categoryColor } from "@/lib/time-categories";

function fmt(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function PhoneTimeSection({ summary }: { summary: PhoneDaySummary }) {
  const hasAny = summary.totalMinutes > 0;
  return (
    <section
      className="fade-in-delay-2 rounded-md border px-4 py-3"
      style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
      aria-label="Phone today"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p
          className="text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          Phone today
        </p>
        <Link
          href="/app/settings#phone-apps"
          className="text-[0.75rem]"
          style={{ color: "var(--text-faint)" }}
        >
          Tracked apps
        </Link>
      </div>

      {!hasAny ? (
        <p className="mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          No time in tracked apps yet today.
        </p>
      ) : (
        <>
          <p className="mt-1 text-[0.9375rem]" style={{ color: "var(--text)" }}>
            <span className="font-semibold tabular">{fmt(summary.totalMinutes)}</span> in apps
            {" · "}
            <span
              className="font-semibold tabular"
              style={{
                color: summary.duringTrackedMinutes > 0 ? "var(--accent-strong)" : "var(--text)",
              }}
            >
              {fmt(summary.duringTrackedMinutes)}
            </span>{" "}
            while a timer ran
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {summary.apps
              .filter((a) => a.minutes > 0)
              .map((a) => (
                <span
                  key={a.app}
                  className="rounded-full border px-2 py-0.5 text-[0.75rem] tabular"
                  style={{ borderColor: "var(--border-faint)", color: "var(--text-muted)" }}
                >
                  {a.app} {fmt(a.minutes)}
                </span>
              ))}
          </div>
          {summary.duringEntries.length > 0 ? (
            <ul className="mt-3 space-y-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {summary.duringEntries.slice(0, 5).map((e) => (
                <li key={e.entryId} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ background: categoryColor(e.category ?? e.label) }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span style={{ color: "var(--text)" }}>{fmt(e.minutes)}</span> on the phone
                    during <span style={{ color: "var(--text)" }}>{e.label}</span>
                    {e.apps.length > 0 ? ` (${e.apps.map((a) => a.app).join(", ")})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              None of it while a timer was running. Nice.
            </p>
          )}
        </>
      )}
    </section>
  );
}
