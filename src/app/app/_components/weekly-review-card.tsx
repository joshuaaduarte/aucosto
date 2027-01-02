import Link from "@/components/app-link";
import { TaskCheck, TaskRow } from "@/components/ui";
import type { HubReviewState, PriorityOutcome, ShipOutcome } from "@/lib/weekly-review";
import { ShipTick } from "./ship-tick";

// The weekly review on Today: a nudge on Saturday to Monday while the week is
// unreviewed, otherwise the three picks it produced, ticked off as they get
// done. Nothing shows the rest of the time.

export function WeeklyReviewCard({
  state,
  outcomes,
  ship = null,
}: {
  state: HubReviewState | null;
  outcomes: PriorityOutcome[];
  ship?: ShipOutcome | null;
}) {
  if (!state) return null;

  if (state.kind === "nudge") {
    return (
      <section
        aria-label="Weekly review"
        className="fade-in flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
        style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      >
        <div className="min-w-0">
          <p
            className="text-[0.6875rem] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            Weekly review · {state.label}
          </p>
          <p className="mt-0.5 text-[0.9rem]" style={{ color: "var(--text)" }}>
            Five minutes: look back at the week and pick three things for the next one.
          </p>
        </div>
        <Link href="/app/review" className="btn-ink h-9 shrink-0 px-3 text-[0.84rem]">
          Start review
        </Link>
      </section>
    );
  }

  const done = outcomes.filter((outcome) => outcome.done).length;
  return (
    <section
      aria-label={state.heading}
      className="fade-in rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p
          className="text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          {state.heading}
        </p>
        <Link
          href="/app/review"
          className="text-[0.75rem] tabular-nums"
          style={{ color: "var(--text-faint)" }}
        >
          {outcomes.length > 0 ? `${done} of ${outcomes.length} done →` : "Review →"}
        </Link>
      </div>
      <ul className="mt-1.5 space-y-0.5">
        {outcomes.map((outcome) => (
          <TaskRow
            key={outcome.id}
            as="li"
            size="sm"
            className="py-0.5"
            done={outcome.done}
            check={<TaskCheck as="span" checked={outcome.done} />}
            title={
              <>
                {outcome.title}
                <span className="sr-only">{outcome.done ? " (done)" : ""}</span>
              </>
            }
          />
        ))}
      </ul>
      {ship ? <ShipTick title={ship.title} shipped={ship.shipped} to={ship.to} forWeek={state.review.forWeek} /> : null}
    </section>
  );
}
