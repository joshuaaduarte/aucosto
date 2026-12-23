"use client";

// Edit the goals: name, hours a week, what counts, and the Monday the change
// starts. Changing next week never moves this week's goalposts.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  GOAL_LIMIT,
  GOAL_MAX_MINUTES,
  GOAL_NAME_MAX,
  JOB_HOURS,
  budgetAddsUp,
  cleanWords,
  type LifeGoal,
} from "@/lib/life-budget";
import { saveGoals } from "../actions";

type Draft = { id: string; name: string; hours: string; words: string };

const toDraft = (goal: LifeGoal): Draft => ({
  id: goal.id,
  name: goal.name,
  hours: String(Math.round((goal.minutes / 60) * 4) / 4),
  words: goal.words.join(", "),
});

const minutesOf = (draft: Draft) => {
  const hours = Number(draft.hours);
  return Number.isFinite(hours) ? Math.min(GOAL_MAX_MINUTES, Math.max(0, Math.round(hours * 60))) : 0;
};

export function GoalEditor({
  goals,
  mondays,
  defaultMonday,
  startOpen,
}: {
  goals: LifeGoal[];
  mondays: Array<{ value: string; label: string }>;
  defaultMonday: string;
  startOpen: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(startOpen);
  const [drafts, setDrafts] = useState<Draft[]>(() => goals.map(toDraft));
  const [monday, setMonday] = useState(defaultMonday);
  const [error, setError] = useState<string | null>(null);

  const change = (id: string, patch: Partial<Draft>) =>
    setDrafts((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const sum = budgetAddsUp(drafts.reduce((total, draft) => total + minutesOf(draft), 0));

  if (!open) {
    return (
      <button type="button" className="btn-ghost" onClick={() => {
        setDrafts(goals.map(toDraft));
        setOpen(true);
      }} data-testid="goals-edit">
        Change goals or hours
      </button>
    );
  }

  const save = () => {
    setError(null);
    startTransition(async () => {
      const result = await saveGoals({
        startsWeek: monday,
        goals: drafts.map((draft) => ({
          id: draft.id,
          name: draft.name,
          minutes: minutesOf(draft),
          words: cleanWords(draft.words.split(",")),
        })),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <form
      className="space-y-5"
      data-testid="goals-editor"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {drafts.map((draft, index) => (
        <fieldset key={draft.id} className="space-y-2">
          <legend className="sr-only">Goal {index + 1}</legend>
          <div className="flex items-center gap-2">
            <input
              aria-label="Goal"
              className="field min-w-0 flex-1"
              value={draft.name}
              maxLength={GOAL_NAME_MAX}
              placeholder="What do you want by the end of the year?"
              onChange={(event) => change(draft.id, { name: event.target.value })}
            />
            <input
              aria-label={`Hours a week for ${draft.name || "this goal"}`}
              className="field w-[4.5rem] shrink-0 text-right tabular-nums"
              type="number"
              inputMode="decimal"
              min={0}
              max={GOAL_MAX_MINUTES / 60}
              step={0.25}
              value={draft.hours}
              onChange={(event) => change(draft.id, { hours: event.target.value })}
            />
            <span className="shrink-0 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              h a week
            </span>
          </div>
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              Counts when an entry or its project says
              <input
                className="field mt-1 w-full"
                value={draft.words}
                placeholder="words, separated by commas"
                onChange={(event) => change(draft.id, { words: event.target.value })}
              />
            </label>
            {drafts.length > 1 ? (
              <button
                type="button"
                className="btn-ghost shrink-0"
                aria-label={`Remove ${draft.name || "this goal"}`}
                onClick={() => setDrafts((rows) => rows.filter((row) => row.id !== draft.id))}
              >
                Remove
              </button>
            ) : null}
          </div>
        </fieldset>
      ))}
      {drafts.length < GOAL_LIMIT ? (
        <button
          type="button"
          className="btn-ghost"
          onClick={() =>
            setDrafts((rows) => [...rows, { id: `g${Date.now().toString(36)}`, name: "", hours: "2", words: "" }])
          }
        >
          Add a goal
        </button>
      ) : null}

      <p className="text-[0.8125rem]" style={{ color: sum.over ? "var(--attention)" : "var(--text-muted)" }}>
        {sum.over
          ? `That adds up to ${sum.total}. After sleep and a job with its commute (${JOB_HOURS}h), a week has about ${sum.free}h.`
          : `Adds up to ${sum.total} of the ${sum.free}h or so a week has after sleep and a job with its commute (${JOB_HOURS}h).`}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Starts
          <select className="field w-auto" value={monday} onChange={(event) => setMonday(event.target.value)}>
            {mondays.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-ink" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {!startOpen ? (
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)}>
            Cancel
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
