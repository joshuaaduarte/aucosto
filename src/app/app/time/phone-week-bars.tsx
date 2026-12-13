import { fmtMinutes, type PhoneDayBar } from "@/lib/phone-nudges";

// The last 7 days of phone app time, today last. One bar per day with its
// minutes and opens, so a heavy day stands out without a chart library.

export function PhoneWeekBars({ week }: { week: PhoneDayBar[] }) {
  const max = Math.max(1, ...week.map((d) => d.minutes));
  const days = week.filter((d) => d.minutes > 0 || d.opens > 0);
  if (days.length < 2) return null;
  const average = Math.round(week.slice(0, -1).reduce((sum, d) => sum + d.minutes, 0) / Math.max(1, week.length - 1));
  return (
    <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--border-faint)" }} data-testid="phone-week">
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
        Last 7 days · {fmtMinutes(average)} a day before today
      </p>
      <ul className="mt-2 space-y-1">
        {week.map((d, index) => {
          const today = index === week.length - 1;
          return (
            <li key={d.day.toISOString()} className="flex items-center gap-2 text-[0.75rem] tabular">
              <span className="w-9 shrink-0" style={{ color: today ? "var(--text)" : "var(--text-faint)" }}>
                {today ? "Today" : d.day.toLocaleDateString("en-US", { weekday: "short" })}
              </span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: "var(--border-faint)" }}>
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${(d.minutes / max) * 100}%`,
                    background: today ? "var(--accent-strong)" : "var(--text-faint)",
                  }}
                />
              </span>
              <span className="w-24 shrink-0 text-right" style={{ color: "var(--text-muted)" }}>
                {fmtMinutes(d.minutes)}
                {d.opens > 0 ? ` · ${d.opens}×` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
