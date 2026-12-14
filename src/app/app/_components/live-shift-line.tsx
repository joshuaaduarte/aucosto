"use client";

// "Running 45 min behind. Dinner with Ana at 5:30 still fits if Wrap up
// drops to 15 min." The fact, then one choice. Nothing moves until "Shift
// the rest" is tapped; a shift can be taken back with one Undo, and "Keep my
// times" leaves the plan as written and goes quiet until the slip grows.
// Pending is plain state (a transition around router.refresh left hub
// buttons stuck, see fit-tasks-card.tsx).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { keepTimesAction, shiftRestAction, undoShiftAction } from "./live-day-actions";

export type LiveShiftView = {
  /** Null when the day is on plan (or the slip was waved off). */
  offer: { headline: string; detail: string | null; changes: string[]; mode?: "behind" | "drifted" } | null;
  /** The latest shift applied today, so Undo survives a reload. */
  lastShift: { batchId: string; moved: number } | null;
};

export function LiveShiftLine({
  view,
  variant = "card",
}: {
  view: LiveShiftView;
  /** "inline": a slim strip inside the plan card, not a tinted card of its own. */
  variant?: "card" | "inline";
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [showChanges, setShowChanges] = useState(false);

  async function run(work: () => Promise<{ ok: boolean; error?: string }>, after: () => void) {
    setPending(true);
    setError(null);
    try {
      const result = await work();
      if (result.ok) {
        after();
        router.refresh();
      } else {
        setError(result.error ?? "That did not work.");
      }
    } catch {
      setError("That did not work.");
    } finally {
      setPending(false);
    }
  }

  const offer = hidden ? null : view.offer;
  if (!offer && !view.lastShift && !note) return null;

  const inline = variant === "inline";
  return (
    <section
      className={inline ? "mt-2 border-l-2 py-1 pl-3" : "fade-in rounded-lg border px-4 py-3"}
      style={
        inline
          ? { borderColor: offer ? "var(--accent)" : "var(--border-soft)" }
          : {
              background: offer ? "var(--accent-tint)" : "var(--bg-page)",
              borderColor: offer ? "var(--accent-tint-strong)" : "var(--border-faint)",
            }
      }
      aria-label="The rest of today"
      data-testid="live-shift"
    >
      {offer ? (
        <div>
          <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
            {offer.headline}
          </p>
          {offer.detail ? (
            <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {offer.detail}
            </p>
          ) : null}
          {showChanges ? (
            <ul className="mt-2 space-y-0.5">
              {offer.changes.map((line) => (
                <li key={line} className="text-[0.8125rem] tabular" style={{ color: "var(--text-muted)" }}>
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          <div className={`${inline ? "mt-2" : "mt-2.5"} flex flex-wrap items-center gap-2`}>
            <button
              type="button"
              className={inline ? "btn-ink h-8 px-3 text-[0.75rem]" : "btn-ink h-9 px-3.5 text-[0.8125rem]"}
              disabled={pending}
              onClick={() =>
                run(shiftRestAction, () => {
                  setNote(null);
                  setShowChanges(false);
                })
              }
            >
              {pending ? "Moving…" : offer.mode === "drifted" ? "Move them" : "Shift the rest"}
            </button>
            <button
              type="button"
              className={inline ? "btn-ghost h-8 px-2.5 text-[0.75rem]" : "btn-ghost h-9 px-3 text-[0.8125rem]"}
              disabled={pending}
              onClick={() => run(keepTimesAction, () => setHidden(true))}
            >
              {offer.mode === "drifted" ? "Leave the plan" : "Keep my times"}
            </button>
            {offer.changes.length > 0 ? (
              <button
                type="button"
                className="h-9 px-1 text-[0.75rem] underline-offset-2 hover:underline"
                style={{ color: "var(--text-faint)" }}
                onClick={() => setShowChanges((open) => !open)}
                aria-expanded={showChanges}
              >
                {showChanges
                  ? "Hide changes"
                  : `See ${offer.changes.length} change${offer.changes.length === 1 ? "" : "s"}`}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {view.lastShift ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${offer ? "mt-2.5 border-t pt-2.5" : ""}`}
          style={{ borderColor: "var(--accent-tint-strong)" }}
        >
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Shifted {view.lastShift.moved} block{view.lastShift.moved === 1 ? "" : "s"}. Your original
            plan is kept.
          </p>
          <button
            type="button"
            className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
            disabled={pending}
            onClick={() => {
              const batchId = view.lastShift!.batchId;
              let kept = 0;
              void run(
                async () => {
                  const result = await undoShiftAction(batchId);
                  if (result.ok) kept = result.kept;
                  return result;
                },
                () =>
                  setNote(
                    kept > 0
                      ? `Taken back. ${kept} left where ${kept === 1 ? "it is" : "they are"} because ${kept === 1 ? "it" : "they"} changed since.`
                      : "Taken back.",
                  ),
              );
            }}
          >
            Undo
          </button>
        </div>
      ) : note ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}

      {error ? (
        <p className="mt-1.5 text-[0.75rem]" role="alert" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
