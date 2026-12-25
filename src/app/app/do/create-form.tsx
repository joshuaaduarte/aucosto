"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DO_BUCKET_SUGGESTIONS, DO_LANE_LABELS, DO_LANES } from "@/lib/do";
import { MentionTextarea } from "@/components/mention-textarea";
import { AddButton } from "@/components/ui/add-button";
import { createDoItemAction, type DoState } from "./actions";
import { useBodyScrollLock } from "../_components/use-body-scroll-lock";
import { TaskDateChips, TaskDateFields, useTaskDateParse } from "./task-date-preview";

const initialState: DoState = undefined;

export function DoCreateForm({
  projects,
}: {
  projects: Array<{ id: string; name: string }>;
}) {
  const [state, formAction, pending] = useActionState(
    createDoItemAction,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const submittedRef = useRef(false);
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);
  const [title, setTitle] = useState("");
  const [lane, setLane] = useState<(typeof DO_LANES)[number]>("next");
  const [estimatedMinutes, setEstimatedMinutes] = useState("");
  const [bucket, setBucket] = useState("");
  const [projectId, setProjectId] = useState("");
  const [notes, setNotes] = useState("");
  const dates = useTaskDateParse(title);

  useEffect(() => {
    if (pending) {
      submittedRef.current = true;
      return;
    }

    if (submittedRef.current && open && !state?.error) {
      submittedRef.current = false;
      const timer = window.setTimeout(() => {
        resetForm();
        setOpen(false);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [open, pending, state]);

  function resetForm() {
    formRef.current?.reset();
    submittedRef.current = false;
    setTitle("");
    setLane("next");
    setEstimatedMinutes("");
    setBucket("");
    setProjectId("");
    setNotes("");
  }

  return (
    <>
      {/* Lives in the page header; on phones the tab bar's "+" also adds a task. */}
      <AddButton
        label="New task"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="do-quick-add"
      />

      {/* Portalled: the trigger sits in the animated page header, and a
          transformed ancestor would trap position: fixed (lessons #6). */}
      {open ? createPortal(
        <div
          className="calendar-modal-backdrop"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            id="do-quick-add"
            role="dialog"
            aria-modal="true"
            aria-labelledby="do-quick-add-title"
            className="calendar-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="do-quick-add-title"
                  className="text-[1.125rem] font-semibold tracking-tight"
                  style={{ color: "var(--text)" }}
                >
                  New task
                </h2>
              </div>

              <button
                type="button"
                className="btn-icon h-8 w-8 rounded-full border"
                style={{ borderColor: "var(--border-faint)" }}
                onClick={() => setOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <form
              ref={formRef}
              action={formAction}
              className="mt-4 space-y-4"
              onSubmit={() => {
                submittedRef.current = true;
              }}
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="do-title"
                  className="block text-[0.75rem] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  Task
                </label>
                <input
                  id="do-title"
                  required
                  placeholder="Call the florist fri, buy gifts by Dec 19, call parents every week"
                  className="field"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
                <TaskDateFields result={dates.result} />
                <TaskDateChips parsed={dates.parsed} onTurnOff={dates.turnOff} />
              </div>

              <div className="space-y-1.5">
                <p
                  id="do-lane-label"
                  className="block text-[0.75rem] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  When
                </p>
                <input type="hidden" name="lane" value={lane} />
                <div className="seg" role="radiogroup" aria-labelledby="do-lane-label">
                  {DO_LANES.map((laneOption) => (
                    <button
                      key={laneOption}
                      type="button"
                      role="radio"
                      aria-checked={lane === laneOption}
                      className="seg-item"
                      onClick={() => setLane(laneOption)}
                    >
                      {DO_LANE_LABELS[laneOption]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Everything else can wait: a task needs a name and a when. */}
              <details className="group">
                <summary
                  className="cursor-pointer list-none text-[0.8125rem] font-medium"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span className="group-open:hidden">＋ Project, estimate, notes</span>
                  <span className="hidden group-open:inline">Project, estimate, notes</span>
                </summary>
                <div className="mt-3 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="do-estimatedMinutes"
                        className="block text-[0.75rem] font-medium"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Estimate
                      </label>
                      <input
                        id="do-estimatedMinutes"
                        name="estimatedMinutes"
                        type="number"
                        inputMode="numeric"
                        min={5}
                        step={5}
                        placeholder="45"
                        className="field"
                        value={estimatedMinutes}
                        onChange={(event) => setEstimatedMinutes(event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="do-bucket"
                        className="block text-[0.75rem] font-medium"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Bucket
                      </label>
                      <input
                        id="do-bucket"
                        name="bucket"
                        list="do-bucket-suggestions"
                        className="field"
                        placeholder="work, wedding, health"
                        value={bucket}
                        onChange={(event) => setBucket(event.target.value)}
                      />
                      <datalist id="do-bucket-suggestions">
                        {DO_BUCKET_SUGGESTIONS.map((suggestion) => (
                          <option key={suggestion} value={suggestion} />
                        ))}
                      </datalist>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="do-projectId"
                        className="block text-[0.75rem] font-medium"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Project <span style={{ color: "var(--text-faint)" }}>(optional)</span>
                      </label>
                      <select
                        id="do-projectId"
                        name="projectId"
                        className="field"
                        value={projectId}
                        onChange={(event) => setProjectId(event.target.value)}
                      >
                        <option value="">No project</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="do-notes"
                      className="block text-[0.75rem] font-medium"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Notes <span style={{ color: "var(--text-faint)" }}>(optional)</span>
                    </label>
                    <MentionTextarea
                      id="do-notes"
                      name="notes"
                      rows={2}
                      className="field min-h-[64px] resize-y"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      helperText="Type @ to link a Rolodex person."
                    />
                  </div>
                </div>
              </details>

              {state?.error ? (
                <p
                  className="rounded-md px-3 py-2 text-[0.8125rem]"
                  style={{
                    background: "var(--accent-tint)",
                    color: "var(--accent-strong)",
                    border: "1px solid var(--accent-tint-strong)",
                  }}
                >
                  {state.error}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    resetForm();
                    setOpen(false);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" disabled={pending} className="btn-ink">
                  {pending ? "Saving..." : "Add task"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
