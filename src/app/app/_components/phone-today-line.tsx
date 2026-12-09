import Link from "next/link";
import type { PhoneDaySummary } from "@/lib/app-usage";

// "Phone today" on the hub: one line, only on days the phone has reported
// app use. The detail (which apps, during which timers) is on Time.

function fmt(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function PhoneTodayLine({ summary }: { summary: PhoneDaySummary | null }) {
  if (!summary || summary.totalMinutes <= 0) return null;
  return (
    <Link
      id="phone-today"
      href="/app/time#phone"
      className="fade-in-delay-1 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <span className="min-w-0 text-[0.875rem]" style={{ color: "var(--text)" }}>
        <span style={{ color: "var(--text-muted)" }}>Phone today: </span>
        <span className="font-semibold tabular">{fmt(summary.totalMinutes)}</span> in apps
        {summary.duringTrackedMinutes > 0 ? (
          <>
            {" · "}
            <span className="font-semibold tabular" style={{ color: "var(--accent-strong)" }}>
              {fmt(summary.duringTrackedMinutes)}
            </span>{" "}
            while a timer ran
          </>
        ) : null}
      </span>
      <span className="shrink-0 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
        →
      </span>
    </Link>
  );
}
