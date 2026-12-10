import { PageAddButton } from "../../_components/page-add-button";

export function CalendarHeader({
  totalTodayCount,
  gapSuggestionCount,
  slippedCount,
}: {
  totalTodayCount: number;
  gapSuggestionCount: number;
  slippedCount: number;
}) {
  return (
    <header className="fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p
              className="text-[0.75rem] font-medium uppercase tracking-wider"
              style={{ color: "var(--text-faint)" }}
            >
              Calendar
            </p>
            <h1
              className="mt-1 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
              style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
            >
              Today
            </h1>
          </div>
          <PageAddButton target="calendar-block" label="New event" />
        </div>
        <p
          className="text-[0.8125rem] sm:max-w-[38rem] sm:text-right"
          style={{ color: "var(--text-muted)" }}
        >
          {totalTodayCount} item{totalTodayCount === 1 ? "" : "s"} today
          {gapSuggestionCount > 0 ? ` · ${gapSuggestionCount} open-slot suggestion${gapSuggestionCount === 1 ? "" : "s"}` : ""}
          {slippedCount > 0 ? ` · ${slippedCount} need attention` : ""}
        </p>
      </div>
    </header>
  );
}
