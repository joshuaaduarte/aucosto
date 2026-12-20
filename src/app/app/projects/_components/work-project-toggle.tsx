"use client";

// "Work project" on the project page: work tasks are only suggested on
// weekdays 8 to 5:30 unless they're due (rules in src/lib/work-tasks.ts).
// Starts from what the app guessed; a tap saves your own answer.

import { useState, useTransition } from "react";
import { setProjectWorkAction } from "../work-actions";

export function WorkProjectToggle({
  projectId,
  work,
  guessed,
}: {
  projectId: string;
  /** Is it work now (your mark, else the app's guess)? */
  work: boolean;
  /** True when no one has set it and `work` is the app's guess. */
  guessed: boolean;
}) {
  const [on, setOn] = useState(work);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function flip() {
    const next = !on;
    setOn(next);
    setError(null);
    startTransition(async () => {
      const result = await setProjectWorkAction({ projectId, work: next });
      if (!result.ok) {
        setOn(!next);
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex items-start justify-between gap-4" data-testid="work-project">
      <div className="min-w-0">
        <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
          Work project
        </p>
        <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          {on
            ? "Its tasks are only suggested on weekdays 8 to 5:30, unless they're due."
            : "Its tasks can be suggested any time."}
          {guessed && on ? " Picked automatically from your Work hub; switch it off if that’s wrong." : ""}
        </p>
        {error ? (
          <p className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
            {error}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Work project"
        onClick={flip}
        disabled={pending}
        className="relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
        style={{ background: on ? "var(--accent)" : "var(--border-strong, var(--border))" }}
        data-testid="work-project-switch"
      >
        <span
          className="inline-block h-5 w-5 rounded-full bg-white shadow transition-transform"
          style={{ transform: on ? "translateX(1.375rem)" : "translateX(0.125rem)" }}
          aria-hidden
        />
      </button>
    </div>
  );
}
