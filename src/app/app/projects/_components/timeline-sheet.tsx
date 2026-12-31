"use client";

// The dates behind a project's bars: up to eight named stages, each with a
// first and last day. Opened from the timeline and from the project page.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  STAGE_LIMIT,
  STAGE_NAME_MAX,
  addDays,
  cleanStages,
  isDay,
  pushStages,
  stagesProblem,
  type TimelineStage,
} from "@/lib/project-timeline";
import { useBodyScrollLock } from "../../_components/use-body-scroll-lock";
import { useSave } from "../../_components/use-save";
import { setProjectTimelineAction } from "../timeline-actions";

type Draft = TimelineStage & { key: number };

export function TimelineSheet({
  project,
  today,
  onClose,
}: {
  project: { id: string; name: string; stages: TimelineStage[] };
  /** YYYY-MM-DD. */
  today: string;
  onClose: () => void;
}) {
  const { busy, save } = useSave();
  useBodyScrollLock(true);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    (project.stages.length > 0 ? project.stages : [{ name: "", start: today, end: "" }]).map((stage, key) => ({
      ...stage,
      key,
    })),
  );
  const nextKey = useRef(STAGE_LIMIT);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stages = drafts.map(({ name, start, end }) => ({ name, start, end }));
  const problem = stagesProblem(stages);
  const canPush = drafts.some((stage) => isDay(stage.end) && stage.end >= today);

  const change = (key: number, patch: Partial<TimelineStage>) =>
    setDrafts((prev) => prev.map((stage) => (stage.key === key ? { ...stage, ...patch } : stage)));

  const addStage = () => {
    const last = cleanStages(stages.filter((stage) => isDay(stage.end))).at(-1);
    const key = nextKey.current++;
    setDrafts((prev) => [...prev, { key, name: "", start: last ? addDays(last.end, 1) : today, end: "" }]);
  };

  const submit = async () => {
    setTouched(true);
    if (problem) return;
    const saved = await save(
      () => setProjectTimelineAction({ projectId: project.id, stages }),
      stages.length > 0 ? "Dates saved" : "Dates removed",
      () => setProjectTimelineAction({ projectId: project.id, stages: project.stages }),
    );
    if (saved) onClose();
  };

  // Portalled: a transformed ancestor would trap position: fixed (lessons #6).
  return createPortal(
    <div className="calendar-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="timeline-sheet-title"
        className="calendar-modal"
        data-testid="timeline-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="timeline-sheet-title"
              className="text-[1.125rem] font-semibold tracking-tight [overflow-wrap:anywhere]"
              style={{ color: "var(--text)" }}
            >
              {project.name}
            </h2>
            <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              Each stage is one bar on the timeline.
            </p>
          </div>
          <button
            type="button"
            className="btn-icon h-8 w-8 shrink-0 rounded-full border"
            style={{ borderColor: "var(--border-faint)" }}
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <form
          className="mt-4 space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {drafts.map((stage, index) => (
            <fieldset
              key={stage.key}
              className="space-y-2 rounded-lg border p-3"
              style={{ borderColor: "var(--border-soft)" }}
            >
              <legend className="sr-only">Stage {index + 1}</legend>
              <div className="flex items-center gap-2">
                <input
                  className="field min-w-0 flex-1"
                  value={stage.name}
                  maxLength={STAGE_NAME_MAX}
                  placeholder="Order parts"
                  aria-label={`Stage ${index + 1} name`}
                  onChange={(event) => change(stage.key, { name: event.target.value })}
                />
                <button
                  type="button"
                  className="btn-icon h-8 w-8 shrink-0 rounded-md"
                  aria-label={`Remove ${stage.name.trim() || `stage ${index + 1}`}`}
                  onClick={() => setDrafts((prev) => prev.filter((other) => other.key !== stage.key))}
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 space-y-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                  <span className="block">First day</span>
                  <input
                    type="date"
                    className="field w-full min-w-0"
                    value={stage.start}
                    onChange={(event) => change(stage.key, { start: event.target.value })}
                  />
                </label>
                <label className="min-w-0 space-y-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                  <span className="block">Last day</span>
                  <input
                    type="date"
                    className="field w-full min-w-0"
                    value={stage.end}
                    min={stage.start || undefined}
                    onChange={(event) => change(stage.key, { end: event.target.value })}
                  />
                </label>
              </div>
            </fieldset>
          ))}

          <div className="flex flex-wrap gap-1.5">
            {drafts.length < STAGE_LIMIT ? (
              <button type="button" className="btn-ghost" onClick={addStage}>
                Add a stage
              </button>
            ) : null}
            {canPush ? (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setDrafts((prev) => pushStages(prev, today, 7) as Draft[])}
              >
                Push what’s left a week
              </button>
            ) : null}
          </div>

          {touched && problem ? (
            <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
              {problem}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-ink" disabled={busy}>
              {busy ? "Saving…" : "Save dates"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
