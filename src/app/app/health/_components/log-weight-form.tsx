"use client";

import { useActionState, useEffect } from "react";
import { logWeightAction, type LogWeightState } from "../actions";

/** One line: a weight in pounds and Save. Writes a `health.weight_logged` event. */
export function LogWeightForm({ onSaved }: { onSaved?: () => void } = {}) {
  const [state, formAction, pending] = useActionState<LogWeightState, FormData>(logWeightAction, {});
  const savedAt = state.ok ? state.at : undefined;
  useEffect(() => {
    if (savedAt) onSaved?.();
    // Only a new save should close the sheet, not a new callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedAt]);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2" data-testid="log-weight">
      <label className="sr-only" htmlFor="health-weight">
        Weight in pounds
      </label>
      <input
        key={state.at ?? 0}
        id="health-weight"
        name="pounds"
        inputMode="decimal"
        placeholder="Weight, lb"
        className="field w-32"
        autoComplete="off"
        required
      />
      <button type="submit" className="btn-ghost" disabled={pending}>
        {pending ? "Saving…" : "Log weight"}
      </button>
      {state.error ? (
        <span className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {state.error}
        </span>
      ) : state.ok ? (
        <span className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Saved.
        </span>
      ) : null}
    </form>
  );
}
