import { PageAddButton } from "../../_components/page-add-button";
import { PageHeader } from "@/components/ui";

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Calendar page header: the shared PageHeader titled "Calendar", the
 * selected day as the eyebrow, one quiet summary line (planned · tracked · not tracked) and the
 * page's one add button. The numbers come from the selected day's timeline
 * model, so they always match what the grid below shows.
 */
export function CalendarHeader({
  title,
  dateLabel,
  summary,
  workload = null,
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
  /** "Rest of today: 3h planned · 2h open · 9 blocks (cap 8)". */
  workload?: { line: string; overCap: boolean } | null;
  /** Last 7 days: share of planned time that has tracked time. */
  weekPct: number | null;
}) {
  const parts: string[] = [];
  // Extra detail for wide screens; on a phone the grid below shows it.
  const wide: string[] = [];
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
    wide.push(
      during > 0
        ? `${formatMinutes(summary.phoneMinutes!)} on phone apps (${formatMinutes(during)} inside tracked time)`
        : `${formatMinutes(summary.phoneMinutes!)} on phone apps`,
    );
  }
  if (weekPct !== null) wide.push(`last 7 days ${weekPct}% of plan tracked`);
  if (parts.length === 0) parts.push("Nothing planned yet");

  return (
    <div data-testid="calendar-header">
      <PageHeader
        title="Calendar"
        eyebrow={title === "Today" ? `Today · ${dateLabel}` : dateLabel}
        subtitle={
          <>
          <span className="tabular">
            {parts.join(" · ")}
            {wide.length > 0 ? (
              <span className="hidden sm:inline" style={{ color: "var(--text-faint)" }}>
                {" · "}
                {wide.join(" · ")}
              </span>
            ) : null}
          </span>
          {workload ? (
            <span
              className="tabular block text-[0.8125rem]"
              data-testid="calendar-workload"
              style={{ color: workload.overCap ? "var(--attention)" : "var(--text-muted)" }}
            >
              {workload.line}
            </span>
          ) : null}
          </>
        }
        actions={<PageAddButton target="calendar-block" label="New event" />}
      />
    </div>
  );
}
