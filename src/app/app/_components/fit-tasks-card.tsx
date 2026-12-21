"use client";

// "3 Today tasks have no time yet. Fit them in": one quiet line on the hub
// plan card and the calendar page. Tapping it shows the proposed times in
// place; each row can be dropped before "Add to my day", and an add can be
// taken back with one Undo. No transition wraps router.refresh (on the hub
// that left buttons stuck), so pending is plain state.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addFitBlocksAction, undoFitBlocksAction } from "./fit-tasks-actions";
import type { FitTasksView } from "./fit-tasks-view";

type Mode = "idle" | "open" | "added";

export function FitTasksCard({
  plan,
  variant,
}: {
  plan: FitTasksView;
  variant: "hub" | "calendar";
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ batchId: string; count: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const rows = plan.rows.filter((row) => !removed.has(row.taskId));
  const hasOffer = plan.rows.length > 0 && plan.count > 0;

  if (mode !== "added" && !note && !hasOffer) return null;

  async function add() {
    if (rows.length === 0) return;
    setPending(true);
    setError(null);
    try {
      const result = await addFitBlocksAction({
        day: plan.day,
        blocks: rows.map((row) => ({ taskId: row.taskId, startIso: row.startIso, endIso: row.endIso })),
      });
      if (result.ok) {
        setAdded({ batchId: result.batchId, count: result.added });
        setMode("added");
        setRemoved(new Set());
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Could not add those.");
    } finally {
      setPending(false);
    }
  }

  async function undo() {
    if (!added) return;
    setPending(true);
    setError(null);
    try {
      const result = await undoFitBlocksAction(added.batchId);
      if (result.ok) {
        setAdded(null);
        setMode("idle");
        setNote(
          result.kept > 0
            ? `Taken back. ${result.kept} kept because time is tracked on it.`
            : "Taken back.",
        );
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Could not undo that.");
    } finally {
      setPending(false);
    }
  }

  const shell =
    variant === "calendar"
      ? "rounded-md border px-4 py-3"
      : "fade-in rounded-lg border px-4 py-2.5";
  const countText = `${plan.count} Today task${plan.count === 1 ? " has" : "s have"} no time yet.`;

  let body: React.ReactNode;
  if (mode === "added" && added) {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Added {added.count} to your day.
        </p>
        <button
          type="button"
          className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
          disabled={pending}
          onClick={undo}
        >
          Undo
        </button>
      </div>
    );
  } else if (mode === "open" && hasOffer) {
    body = (
      <div>
        <p className="text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
          Proposed times
        </p>
        <ul className="mt-1.5 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {rows.map((row) => (
            <li key={`${row.taskId}-${row.startIso}`} className="flex items-center gap-3 py-1.5">
              <span
                className="w-[4.5rem] shrink-0 text-[0.8125rem] tabular"
                style={{ color: "var(--text)" }}
              >
                {row.timeLabel}
              </span>
              <span
                className="min-w-0 flex-1 truncate text-[0.875rem]"
                style={{ color: "var(--text)" }}
              >
                {row.title}
              </span>
              <span
                className="shrink-0 text-[0.75rem] tabular"
                style={{ color: "var(--text-faint)" }}
              >
                {row.lengthLabel}
              </span>
              <button
                type="button"
                className="btn-icon h-8 w-8 shrink-0 text-[0.875rem]"
                aria-label={`Leave out ${row.title}`}
                disabled={pending}
                onClick={() => setRemoved((current) => new Set([...current, row.taskId]))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {rows.length === 0 ? (
          <p className="mt-1 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
            Nothing left to add.
          </p>
        ) : null}
        {plan.notFit.length > 0 ? (
          <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {plan.notFit.length === 1
              ? `${plan.notFit[0]!.title} doesn't fit. ${plan.notFit[0]!.reason}`
              : `${plan.notFit.length} more don't fit. ${plan.notFit[0]!.reason}`}
          </p>
        ) : null}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-ink h-9 px-3.5 text-[0.8125rem]"
            disabled={pending || rows.length === 0}
            onClick={add}
          >
            {pending ? "Adding…" : "Add to my day"}
          </button>
          <button
            type="button"
            className="btn-ghost h-9 px-3 text-[0.8125rem]"
            disabled={pending}
            onClick={() => {
              setMode("idle");
              setRemoved(new Set());
              setError(null);
            }}
          >
            Not now
          </button>
        </div>
      </div>
    );
  } else if (hasOffer) {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {note ? `${note} ` : ""}
          {countText}
        </p>
        <button
          type="button"
          className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem] font-medium"
          style={{ color: "var(--accent-strong)" }}
          onClick={() => {
            setNote(null);
            setMode("open");
          }}
        >
          Fit them in
        </button>
      </div>
    );
  } else {
    body = (
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {note}
      </p>
    );
  }

  return (
    <section
      className={shell}
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
      aria-label="Today tasks with no time yet"
    >
      {body}
      {error ? (
        <p className="mt-1.5 text-[0.75rem]" role="alert" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
