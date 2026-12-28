"use client";

// A project's next step, ready to act on: tick it, start a timer on it, put
// it in an open half hour, or swap it for something smaller. Ticking it
// brings up the next one, or asks for it when nothing is lined up. Used on
// Today, the Projects page and a project's own page.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TaskCheck, TaskRow } from "@/components/ui";
import { STEP_MINUTES, type NextStepView } from "@/lib/project-steps";
import {
  bookStepAction,
  completeStepAction,
  reopenStepAction,
  setStepAction,
  startStepAction,
  unbookStepAction,
  type StepResult,
} from "../step-actions";

type Booked = { blockId: string; taskId: string | null; label: string };
type Done = { kind: "do" | "project"; id: string; title: string };

export function NextStepControl({ view }: { view: NextStepView }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState<"none" | "times" | "change">("none");
  const [draft, setDraft] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { projectId } = view;
  // Until the refresh lands, the page still holds the step just ticked.
  const catchingUp = done !== null && view.step?.id === done.id;
  const step = catchingUp ? null : view.step;

  // Not a transition: with router.refresh inside one, Today never leaves the
  // pending state and the buttons stay disabled.
  async function act<T>(work: () => Promise<StepResult<T>>, after: (value: T) => void) {
    setError(null);
    setPending(true);
    try {
      const result = await work();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      after(result.value);
      router.refresh();
    } catch {
      setError("That didn't go through. Try again.");
    } finally {
      setPending(false);
    }
  }

  const setStep = (title: string) =>
    act(() => setStepAction(projectId, title), () => {
      setDraft("");
      setDone(null);
      setBooked(null);
      setOpen("none");
    });

  const asking = (!step && !catchingUp) || open === "change";
  const bookedLabel = booked?.label ?? view.booked;

  return (
    <div className="space-y-2" data-testid={`next-step-${projectId}`} aria-busy={pending}>
      {done ? (
        <p
          className="flex flex-wrap items-center gap-x-2 text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
          role="status"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">Done: {done.title}</span>
          <button
            type="button"
            className="btn-ghost"
            disabled={pending}
            onClick={() => act(() => reopenStepAction(projectId, done), () => setDone(null))}
          >
            Undo
          </button>
        </p>
      ) : null}

      {view.pickUp ? (
        <p
          className="text-[0.8125rem] [overflow-wrap:anywhere]"
          style={{ color: "var(--text-muted)" }}
          data-testid={`pick-up-${projectId}`}
        >
          You said to start with: {view.pickUp}
        </p>
      ) : null}

      {step ? (
        <TaskRow
          size="sm"
          check={
            <TaskCheck
              disabled={pending}
              aria-label={`Mark done: ${step.title}`}
              onClick={() =>
                act(() => completeStepAction(projectId, step.title), (value) => {
                  setDone(value);
                  setBooked(null);
                  setOpen("none");
                })
              }
            />
          }
          title={step.title}
        />
      ) : null}

      {step && !asking ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {view.running ? (
            <span className="px-1 text-[0.8125rem] font-medium" style={{ color: "var(--accent-strong)" }}>
              Timer running
            </span>
          ) : (
            <button
              type="button"
              className="btn-ghost"
              disabled={pending}
              onClick={() => act(() => startStepAction(projectId), () => setOpen("none"))}
            >
              Start now
            </button>
          )}
          {bookedLabel ? (
            <span
              className="inline-flex items-center gap-1 px-1 text-[0.8125rem]"
              style={{ color: "var(--text-muted)" }}
              role="status"
            >
              On your calendar {bookedLabel}
              {booked ? (
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={pending}
                  onClick={() =>
                    act(
                      () => unbookStepAction(projectId, { blockId: booked.blockId, taskId: booked.taskId }),
                      () => setBooked(null),
                    )
                  }
                >
                  Undo
                </button>
              ) : null}
            </span>
          ) : view.slots.length > 0 && !view.running ? (
            <button
              type="button"
              className="btn-ghost"
              aria-expanded={open === "times"}
              disabled={pending}
              onClick={() => setOpen(open === "times" ? "none" : "times")}
            >
              Pick a time
            </button>
          ) : null}
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen("change")}>
            Change
          </button>
        </div>
      ) : null}

      {step && open === "times" && !bookedLabel ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-full text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {STEP_MINUTES} minutes, open on your calendar
          </span>
          {view.slots.map((slot) => (
            <button
              key={slot.iso}
              type="button"
              className="btn-ghost"
              disabled={pending}
              onClick={() =>
                act(() => bookStepAction(projectId, slot.iso), (value) => {
                  setBooked({ ...value, label: slot.label });
                  setOpen("none");
                })
              }
            >
              {slot.label}
            </button>
          ))}
        </div>
      ) : null}

      {asking ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) setStep(draft);
          }}
        >
          <label className="block text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {step ? "What should come first?" : "What's next?"}
            <input
              className="field mt-1 w-full"
              value={draft}
              maxLength={200}
              enterKeyHint="done"
              placeholder={`Something you could do in ${STEP_MINUTES} minutes`}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          {view.others.length > 0 ? (
            <div className="flex flex-col items-start gap-1">
              {view.others.map((other) => (
                <button
                  key={other.id}
                  type="button"
                  disabled={pending}
                  onClick={() => setStep(other.title)}
                  className="w-full rounded-md px-2 py-1.5 text-left text-[0.8125rem] transition-colors hover:bg-bg-hover [@media(pointer:coarse)]:min-h-[2.75rem]"
                  style={{ background: "var(--bg-tint)", color: "var(--text)" }}
                >
                  {other.title}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex gap-1.5">
            <button type="submit" className="btn-ink" disabled={pending || !draft.trim()}>
              Save
            </button>
            {step ? (
              <button type="button" className="btn-ghost" onClick={() => setOpen("none")}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
