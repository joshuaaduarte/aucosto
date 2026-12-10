// "How long things really take": learned durations per block name, with
// the data minimums shown as progress ("learning, 3 of 5") until each
// calculation has enough real sessions. Math in src/lib/learned-durations.ts.

import { JoinedNames } from "./joined-names";
import {
  DURATION_MINIMUMS,
  formatMinutes,
  type DurationStat,
} from "@/lib/learned-durations";

const RECENT_DAYS = 30;
const MAX_ROWS = 8;

export function pickDurationRows(stats: DurationStat[], now: Date): DurationStat[] {
  const since = now.getTime() - RECENT_DAYS * 86_400_000;
  return stats
    .filter((stat) => stat.lastAt.getTime() >= since && stat.measured + stat.excluded >= 2)
    .sort(
      (a, b) =>
        Number(b.status === "ready") - Number(a.status === "ready") ||
        b.measured - a.measured,
    )
    .slice(0, MAX_ROWS);
}

function overPlanText(stat: DurationStat): string | null {
  if (stat.overPlanPct === null || stat.plannedMinutes === null) return null;
  if (Math.abs(stat.overPlanPct) < 10) return "about as planned";
  return stat.overPlanPct > 0
    ? `${stat.overPlanPct}% over plan`
    : `${Math.abs(stat.overPlanPct)}% under plan`;
}

export function DurationsSection({ rows }: { rows: DurationStat[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <p
          className="text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          How long things really take
        </p>
        <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          Last 90 days
        </p>
      </div>
      <ul className="divide-y" style={{ borderColor: "var(--border-soft)" }}>
        {rows.map((stat) => {
          const over = overPlanText(stat);
          return (
            <li
              key={stat.key}
              className="flex items-baseline justify-between gap-3 py-2"
              style={{ borderColor: "var(--border-soft)" }}
            >
              <span className="min-w-0 text-[0.875rem]" style={{ color: "var(--text)" }}>
                <span className="block truncate">{stat.label}</span>
                <JoinedNames names={stat.aliasLabels} />
              </span>
              {stat.usualMinutes !== null ? (
                <span className="shrink-0 text-right text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  usually{" "}
                  <span className="tabular font-semibold" style={{ color: "var(--text)" }}>
                    {formatMinutes(stat.usualMinutes)}
                  </span>
                  {stat.plannedMinutes !== null ? ` · planned ${formatMinutes(stat.plannedMinutes)}` : ""}
                  {over ? ` · ${over}` : ""}
                  {stat.safeMinutes !== null ? ` · safe ${formatMinutes(stat.safeMinutes)}` : ""}
                </span>
              ) : (
                <span className="shrink-0 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
                  learning · {stat.measured} of {DURATION_MINIMUMS.usual}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        {`A length is used after ${DURATION_MINIMUMS.usual} real sessions, “running long” checks after ${DURATION_MINIMUMS.historyAlert}, and the safe estimate after ${DURATION_MINIMUMS.safe}. Guessed times, one-tap “happened as planned” and forgotten timers don’t count.`}
      </p>
    </div>
  );
}
