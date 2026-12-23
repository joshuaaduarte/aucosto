// One row per goal: hours against the week's budget, what's left, and (on the
// Goals page) what counted. Shared by Goals and the weekly review.

import { formatMinutes } from "@/lib/learned-durations";
import type { BudgetWeek, GoalWeek } from "@/lib/life-budget";
import { categoryColor } from "@/lib/time-categories";
import { CountAsSelect, type GoalChoice } from "./count-as-select";

function Bar({ goal }: { goal: GoalWeek }) {
  const color = categoryColor(goal.name);
  const maybe =
    goal.budgetMinutes > 0 ? Math.min(1 - goal.share, goal.maybeMinutes / goal.budgetMinutes) : 0;
  return (
    <div
      role="meter"
      aria-label={`${goal.name}: ${formatMinutes(goal.minutes)} of ${formatMinutes(goal.budgetMinutes)}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(goal.share * 100)}
      className="mt-2 flex h-2 overflow-hidden rounded-full"
      style={{ background: "var(--bg-tint-strong)" }}
    >
      {goal.minutes > 0 ? (
        <div className="h-full" style={{ width: `${Math.max(2, goal.share * 100)}%`, background: color }} />
      ) : null}
      {maybe > 0 ? <div className="h-full" style={{ width: `${maybe * 100}%`, background: color, opacity: 0.3 }} /> : null}
    </div>
  );
}

/** The weeks before, as small bars on one scale, oldest first. */
function History({ goal }: { goal: GoalWeek }) {
  const max = Math.max(...goal.history, goal.budgetMinutes, 1);
  return (
    <div className="flex items-end gap-3">
      {goal.history.map((minutes, index) => {
        const ago = goal.history.length - index;
        return (
          <div key={ago} className="min-w-0 flex-1 text-center">
            <div className="flex h-10 items-end">
              <div
                className="w-full rounded-sm"
                style={{
                  height: `${Math.max(4, (minutes / max) * 100)}%`,
                  background: minutes > 0 ? categoryColor(goal.name) : "var(--bg-tint-strong)",
                }}
              />
            </div>
            <p className="mt-1 text-[0.6875rem] tabular-nums" style={{ color: "var(--text-muted)" }}>
              {minutes > 0 ? formatMinutes(minutes) : "0h"}
            </p>
            <p className="text-[0.625rem]" style={{ color: "var(--text-faint)" }}>
              {ago === 1 ? "week before" : `${ago} before`}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function GoalRows({ view, choices }: { view: BudgetWeek; choices?: GoalChoice[] }) {
  return (
    <ul className="space-y-5">
      {view.goals.map((goal) => (
        <li key={goal.id} data-testid={`goal-${goal.id}`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
              {goal.name}
            </span>
            <span className="shrink-0 text-[0.8125rem] tabular-nums" style={{ color: "var(--text)" }}>
              {goal.minutes > 0 ? formatMinutes(goal.minutes) : "0h"}
              {view.judged ? (
                <span style={{ color: "var(--text-faint)" }}> of {formatMinutes(goal.budgetMinutes)}</span>
              ) : null}
            </span>
          </div>
          <Bar goal={goal} />
          <p className="mt-1.5 text-[0.75rem]" style={{ color: goal.status === "funded" ? "var(--text)" : "var(--text-muted)" }}>
            {goal.status === "funded" ? "✓ Funded" : goal.line}
            {goal.maybeMinutes > 0 ? (
              <span style={{ color: "var(--text-faint)" }}>
                {" "}
                · maybe {formatMinutes(goal.maybeMinutes)} more at the Mac ({goal.maybeWhy}), not logged
              </span>
            ) : null}
          </p>
          {choices ? (
            <details className="mt-1">
              <summary
                className="flex cursor-pointer items-center text-[0.75rem] underline underline-offset-2 [@media(pointer:coarse)]:min-h-[2.5rem]"
                style={{ color: "var(--text-faint)" }}
              >
                What counted, and the weeks before
              </summary>
              <div className="mt-2 space-y-4 pb-1">
                {goal.activities.length > 0 ? (
                  <ActivityList rows={goal.activities} choices={choices} current={goal.id} />
                ) : (
                  <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                    No tracked time counted this week.
                  </p>
                )}
                {goal.history.length > 0 ? <History goal={goal} /> : null}
              </div>
            </details>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ActivityList({
  rows,
  choices,
  current,
}: {
  rows: BudgetWeek["other"];
  choices: GoalChoice[];
  current: string | null;
}) {
  return (
    <ul className="space-y-1.5">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center justify-between gap-3 text-[0.8125rem]">
          <span className="min-w-0 flex-1 break-words" style={{ color: "var(--text)" }}>
            {row.label}{" "}
            <span className="whitespace-nowrap tabular-nums" style={{ color: "var(--text-faint)" }}>
              {formatMinutes(row.minutes)}
            </span>
          </span>
          {row.key ? (
            <CountAsSelect activityKey={row.key} label={row.label} choices={choices} current={current} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
