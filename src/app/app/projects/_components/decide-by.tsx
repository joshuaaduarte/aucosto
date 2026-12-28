"use client";

// "If this hasn't happened by this date, I stop or change it": written on the
// project page, asked on Today when the day comes (src/lib/decide-by.ts).

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DECIDE_BY_MAX, type DecideBy, type DecideByAnswer } from "@/lib/decide-by";
import { useSave } from "../../_components/use-save";
import { answerDecideByAction, setDecideByAction, undoDecideByAction } from "../decide-by-actions";

const dayLabel = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

const ANSWERED: Record<DecideByAnswer, string> = {
  happened: "It happened.",
  park: "You parked the project.",
  change: "You chose to change the plan. Set the next date when you're ready.",
};

export function DecideByCard({ projectId, row, why }: { projectId: string; row: DecideBy | null; why: ReactNode }) {
  const { busy, save } = useSave();
  const [open, setOpen] = useState(false);
  const [sign, setSign] = useState(row?.sign ?? "");
  const [on, setOn] = useState(row?.on ?? "");

  const edit = () => {
    setSign(row?.answer ? "" : (row?.sign ?? ""));
    setOn(row?.answer ? "" : (row?.on ?? ""));
    setOpen(true);
  };

  return (
    <div className="space-y-2" data-testid="decide-by">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Decide-by date
          </p>
          {open ? null : (
            <p className="text-[0.75rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
              {row
                ? `By ${dayLabel(row.on)}: ${row.sign}${row.answer ? `. ${ANSWERED[row.answer]}` : ""}`
                : "What should have happened by when, for you to go on?"}
            </p>
          )}
        </div>
        {open ? null : (
          <button type="button" className="btn-ghost shrink-0" onClick={edit}>
            {row ? (row.answer ? "Set the next" : "Change") : "Set one"}
          </button>
        )}
      </div>
      {open ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save(() => setDecideByAction({ projectId, sign, on: on || null }), `Saved. Today asks on ${dayLabel(on)}.`).then(
              (saved) => saved && setOpen(false),
            );
          }}
        >
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
            <input
              className="field w-full"
              value={sign}
              maxLength={DECIDE_BY_MAX}
              placeholder="Three people have used it twice"
              aria-label="What should have happened"
              onChange={(event) => setSign(event.target.value)}
            />
            <input className="field w-full" type="date" value={on} aria-label="By when" onChange={(event) => setOn(event.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="submit" className="btn-ink" disabled={busy || !sign.trim() || !on}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
            {row && !row.answer ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() =>
                  void save(
                    () => setDecideByAction({ projectId, sign: "", on: null }),
                    "Date removed",
                    () => setDecideByAction({ projectId, sign: row.sign, on: row.on }),
                  ).then((saved) => saved && setOpen(false))
                }
              >
                Remove
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
      {why}
    </div>
  );
}

/** Today's row on the day: did it happen, and if not, what now. */
export function DecideByAsk({ projectId, sign, on }: { projectId: string; sign: string; on: string }) {
  const router = useRouter();
  const { busy, save } = useSave();
  const answer = async (choice: DecideByAnswer, message: string) => {
    const saved = await save(
      () => answerDecideByAction({ projectId, answer: choice }),
      message,
      (result) => undoDecideByAction({ projectId, parkedFrom: result.parkedFrom }),
    );
    if (saved && choice === "change") router.push(`/app/projects/${projectId}`);
  };
  return (
    <div className="space-y-2.5">
      <p className="text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
        You wrote: by {dayLabel(on)}, {sign}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="btn-ink" disabled={busy} onClick={() => void answer("happened", "Good. Keep going.")}>
          It happened
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void answer("change", "Change the plan, then set the next date")}>
          Change the plan
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void answer("park", "Parked. Your time is free for the rest.")}>
          Park the project
        </button>
      </div>
    </div>
  );
}
