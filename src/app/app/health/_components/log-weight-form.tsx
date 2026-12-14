"use client";

import { useActionState } from "react";
import { logWeightAction, type LogWeightState } from "../actions";

/** One line: a weight in pounds and Save. Writes a `health.weight_logged` event. */
export function LogWeightForm() {
  const [state, formAction, pending] = useActionState<LogWeightState, FormData>(logWeightAction, {});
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
