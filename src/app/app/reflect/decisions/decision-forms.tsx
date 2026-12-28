"use client";

// Write a big decision down, answer it on its day, or remove it.

import { useState } from "react";
import { SegmentedButtons } from "@/components/ui";
import { DECISION_MAX, DECISION_OUTCOMES, OUTCOME_LABEL, SURE_CHOICES, type Decision } from "@/lib/decisions";
import { useSave } from "../../_components/use-save";
import { checkDecisionAction, logDecisionAction, removeDecisionAction } from "./actions";

export function LogDecision({ today }: { today: string }) {
  const { busy, save } = useSave();
  const [decision, setDecision] = useState("");
  const [expect, setExpect] = useState("");
  const [sure, setSure] = useState("70");
  const [checkOn, setCheckOn] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save(() => logDecisionAction({ decision, expect, sure: Number(sure), checkOn }), "Written down. Today asks on the day.").then(
          (saved) => {
            if (!saved) return;
            setDecision("");
            setExpect("");
            setCheckOn("");
          },
        );
      }}
    >
      <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        What did you decide?
        <input className="field mt-1 w-full" value={decision} maxLength={DECISION_MAX} placeholder="Rent closer to work" onChange={(event) => setDecision(event.target.value)} />
      </label>
      <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        What do you expect to happen?
        <input className="field mt-1 w-full" value={expect} maxLength={DECISION_MAX} placeholder="I'm home by 6 most days" onChange={(event) => setExpect(event.target.value)} />
      </label>
      <div>
        <p className="mb-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          How sure are you? (%)
        </p>
        <SegmentedButtons aria-label="How sure, in percent" value={sure} onChange={setSure} options={SURE_CHOICES.map((n) => ({ value: String(n), label: String(n) }))} />
      </div>
      <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        Look back on
        <input className="field mt-1 w-full" type="date" min={today} value={checkOn} onChange={(event) => setCheckOn(event.target.value)} />
      </label>
      <button type="submit" className="btn-ink" disabled={busy || !decision.trim() || !expect.trim() || !checkOn}>
        {busy ? "Saving…" : "Write it down"}
      </button>
    </form>
  );
}

/** Did it turn out as expected? Used on Today and on the page. */
export function CheckDecision({ id, expect, sure }: { id: string; expect: string; sure: number }) {
  const { busy, save } = useSave();
  return (
    <div className="space-y-2.5">
      <p className="text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
        You were {sure}% sure of this: {expect}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {DECISION_OUTCOMES.map((outcome) => (
          <button
            key={outcome}
            type="button"
            className="btn-ghost border"
            style={{ borderColor: "var(--border)" }}
            disabled={busy}
            onClick={() => void save(() => checkDecisionAction({ id, outcome }), "Saved", () => checkDecisionAction({ id, outcome: null }))}
          >
            {OUTCOME_LABEL[outcome]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RemoveDecision({ row }: { row: Pick<Decision, "id" | "decision" | "expect" | "sure" | "checkOn"> }) {
  const { busy, save } = useSave();
  return (
    <button
      type="button"
      className="btn-ghost shrink-0"
      disabled={busy}
      aria-label={`Remove ${row.decision}`}
      onClick={() => void save(() => removeDecisionAction(row.id), "Removed", () => logDecisionAction(row))}
    >
      Remove
    </button>
  );
}
