"use client";

// Start a two-week trial, or decide on the one that's running.

import { useState } from "react";
import { SegmentedButtons } from "@/components/ui";
import { TRIAL_IDEAS, TRIAL_IDEA_MAX, TRIAL_MEASURES, type TrialMeasure } from "@/lib/trials";
import { useSave } from "../../_components/use-save";
import { closeTrialAction, reopenTrialAction, startTrialAction } from "./actions";

export function StartTrial({
  projects,
  initial,
}: {
  projects: Array<{ id: string; name: string }>;
  /** The last one, when you chose to change it. */
  initial: { idea: string; measure: TrialMeasure } | null;
}) {
  const { busy, save } = useSave();
  const [idea, setIdea] = useState(initial?.idea ?? "");
  const [measure, setMeasure] = useState<TrialMeasure>(initial?.measure ?? "sleep");
  const [projectId, setProjectId] = useState("");

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!idea.trim()) return;
        void save(() => startTrialAction({ idea, measure, projectId: projectId || null }), "Started. Two weeks from here.");
      }}
    >
      <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        What will you try?
        <input
          className="field mt-1 w-full"
          value={idea}
          maxLength={TRIAL_IDEA_MAX}
          placeholder="Charge the phone outside the bedroom"
          onChange={(event) => setIdea(event.target.value)}
          data-testid="trial-idea"
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {TRIAL_IDEAS.map((option) => (
          <button
            key={option.idea}
            type="button"
            className="btn-ghost h-auto whitespace-normal border px-3 py-1.5 text-left text-[0.8125rem]"
            style={{ borderColor: idea === option.idea ? "var(--text)" : "var(--border-soft)" }}
            onClick={() => {
              setIdea(option.idea);
              setMeasure(option.measure);
            }}
          >
            {option.idea}
          </button>
        ))}
      </div>
      <div>
        <p className="mb-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          What should it change?
        </p>
        <SegmentedButtons
          aria-label="What it should change"
          value={measure}
          onChange={(value) => setMeasure(value as TrialMeasure)}
          options={TRIAL_MEASURES.map((option) => ({ value: option.key, label: option.short }))}
        />
      </div>
      {measure === "project" ? (
        <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          Which project?
          <select className="field mt-1 w-full" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">All of them</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button type="submit" className="btn-ink" disabled={busy || !idea.trim()} data-testid="trial-start">
        {busy ? "Starting…" : "Start two weeks"}
      </button>
    </form>
  );
}

const CHOICES = [
  { decision: "keep", label: "Keep it", message: "Kept" },
  { decision: "change", label: "Change it", message: "Change it below and go again" },
  { decision: "drop", label: "Drop it", message: "Dropped. Now you know." },
] as const;

export function DecideTrial({ id, over }: { id: string; over: boolean }) {
  const { busy, save } = useSave();
  const close = (decision: string, message: string) =>
    save(() => closeTrialAction({ id, decision }), message, () => reopenTrialAction(id));
  return (
    <div className="flex flex-wrap gap-1.5">
      {over ? (
        CHOICES.map((choice, index) => (
          <button
            key={choice.decision}
            type="button"
            className={index === 0 ? "btn-ink" : "btn-ghost"}
            disabled={busy}
            onClick={() => void close(choice.decision, choice.message)}
          >
            {choice.label}
          </button>
        ))
      ) : (
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void close("stopped", "Stopped")}>
          Stop early
        </button>
      )}
    </div>
  );
}
