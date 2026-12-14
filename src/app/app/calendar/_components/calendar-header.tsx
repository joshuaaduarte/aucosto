import { PageAddButton } from "../../_components/page-add-button";

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Calendar page header, Apple/Fantastical style: the selected day as the
 * title, one quiet summary line (planned · tracked · not tracked) and the
 * page's one add button. The numbers come from the selected day's timeline
 * model, so they always match what the grid below shows.
 */
export function CalendarHeader({
  title,
  dateLabel,
  summary,
  weekPct,
}: {
  /** "Today" or "Tue, Dec 15". */
  title: string;
  /** "Monday, December 14". */
  dateLabel: string;
  summary: {
    plannedCount: number;
    doneCount: number;
    trackedMinutes: number;
    untrackedMinutes: number;
    phoneMinutes?: number;
    phoneDuringTrackedMinutes?: number;
  };
  /** Last 7 days: share of planned time that has tracked time. */
  weekPct: number | null;
}) {
  const parts: string[] = [];
  if (summary.plannedCount > 0) {
    parts.push(
      summary.doneCount > 0
        ? `${summary.doneCount} of ${summary.plannedCount} planned done`
        : `${summary.plannedCount} planned`,
    );
  }
  if (summary.trackedMinutes > 0) {
    parts.push(`${formatMinutes(summary.trackedMinutes)} tracked`);
  }
  if (summary.untrackedMinutes > 0) {
    parts.push(`${formatMinutes(summary.untrackedMinutes)} not tracked`);
  }
  if ((summary.phoneMinutes ?? 0) > 0) {
    const during = summary.phoneDuringTrackedMinutes ?? 0;
    parts.push(
      during > 0
        ? `${formatMinutes(summary.phoneMinutes!)} on phone apps (${formatMinutes(during)} inside tracked time)`
        : `${formatMinutes(summary.phoneMinutes!)} on phone apps`,
    );
  }
  if (parts.length === 0) parts.push("Nothing planned yet");

  return (
    <header className="fade-in" data-testid="calendar-header">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p
            className="text-[0.75rem] font-medium"
            style={{ color: "var(--text-faint)" }}
          >
            {dateLabel}
          </p>
          <h1
            className="mt-0.5 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
            style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
          >
            {title}
          </h1>
        </div>
        <PageAddButton target="calendar-block" label="New event" />
      </div>
      <p
        className="mt-1.5 text-[0.8125rem] tabular"
        style={{ color: "var(--text-muted)" }}
      >
        {parts.join(" · ")}
        {weekPct !== null ? (
          <span className="hidden sm:inline" style={{ color: "var(--text-faint)" }}>
            {" "}
            · last 7 days {weekPct}% of plan tracked
          </span>
        ) : null}
      </p>
    </header>
  );
}
