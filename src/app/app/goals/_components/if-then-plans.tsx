"use client";

// One plan per goal: "If ___, I'll ___". Written once here; it comes back on
// Today or on the pause screen when it happens (src/lib/if-then.ts).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IF_THEN_MAX, IF_THEN_TRIGGERS, triggerWhen, type IfThenPlan, type IfThenTrigger } from "@/lib/if-then";
import { NOT_SAVED, showToast } from "../../_components/app-toast";
import { saveIfThen } from "../actions";

type Row = { goalId: string; goalName: string; plan: IfThenPlan | null };

function PlanRow({ goalId, goalName, plan }: Row) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<IfThenTrigger>(plan?.trigger ?? "short_sleep");
  const [then, setThen] = useState(plan?.then ?? "");
  const [busy, setBusy] = useState(false);

  const save = async (next: { trigger: IfThenTrigger; then: string }, message: string, back?: () => Promise<unknown>) => {
    setBusy(true);
    try {
      const result = await saveIfThen({ goalId, ...next });
      if (!result.ok) {
        showToast({ message: result.error });
        return;
      }
      setOpen(false);
      showToast({ message, onUndo: back });
      router.refresh();
    } catch {
      showToast({ message: NOT_SAVED });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2" data-testid={`if-then-${goalId}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
            {goalName}
          </p>
          {plan && !open ? (
            <p className="text-[0.8125rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
              If {triggerWhen(plan.trigger)}, I&apos;ll {plan.then}
              {plan.used > 0 ? ` (did it ${plan.used === 1 ? "once" : `${plan.used} times`})` : ""}
            </p>
          ) : null}
        </div>
        {open ? null : (
          <button
            type="button"
            className="btn-ghost shrink-0"
            aria-label={`${plan ? "Change" : "Write"} the plan for ${goalName}`}
            onClick={() => {
              setTrigger(plan?.trigger ?? "short_sleep");
              setThen(plan?.then ?? "");
              setOpen(true);
            }}
          >
            {plan ? "Change" : "Write one"}
          </button>
        )}
      </div>
      {open ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (then.trim()) void save({ trigger, then }, "Saved. You'll see it when it happens.");
          }}
        >
          <label className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            If
            <select
              className="field mt-1 w-full"
              value={trigger}
              onChange={(event) => setTrigger(event.target.value as IfThenTrigger)}
            >
              {IF_THEN_TRIGGERS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.when}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            I&apos;ll
            <input
              className="field mt-1 w-full"
              value={then}
              maxLength={IF_THEN_MAX}
              enterKeyHint="done"
              placeholder="do one 25-minute block before anything else"
              onChange={(event) => setThen(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button type="submit" className="btn-ink" disabled={busy || !then.trim()}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
            {plan ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() =>
                  void save({ trigger: plan.trigger, then: "" }, "Plan removed", () =>
                    saveIfThen({ goalId, trigger: plan.trigger, then: plan.then }),
                  )
                }
              >
                Remove
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </li>
  );
}

export function IfThenPlans({ rows }: { rows: Row[] }) {
  return (
    <ul className="space-y-4">
      {rows.map((row) => (
        <PlanRow key={row.goalId} {...row} />
      ))}
    </ul>
  );
}
