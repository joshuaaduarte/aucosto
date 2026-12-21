"use client";

// "Your usual Thursday": the learned day template (src/lib/day-template.ts),
// sized by how long things really take, with one tap to add it to the
// calendar as tentative blocks.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { draftUsualDayAction, undoDayDraftAction } from "./actions";
import { Card } from "@/components/ui";

export type UsualDayRow = {
  title: string;
  /** Pre-formatted "6:30–7:51 AM". */
  window: string;
  /** "1h 21m · your usual". */
  length: string;
  shifted: boolean;
};

export function UsualDay({
  target,
  heading,
  rows,
  learning,
  leftOut = null,
  calendarHref,
}: {
  target: "today" | "tomorrow";
  heading: string;
  rows: UsualDayRow[];
  learning: string | null;
  /** "Left out Dash: something's already on the calendar at that time." */
  leftOut?: string | null;
  calendarHref: string;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoable, setUndoable] = useState(false);

  const add = () => {
    setBusy(true);
    setNote(null);
    draftUsualDayAction(target)
      .then((result) => {
        setUndoable(result.ok && result.added > 0);
        setNote(
          result.ok
            ? result.added > 0
              ? `Added ${result.added} blocks as drafts. Move or delete any of them on the calendar.`
              : "Your usual blocks are already there."
            : result.error,
        );
        router.refresh();
      })
      .catch(() => setNote("Could not draft the day."))
      .finally(() => setBusy(false));
  };

  const undo = () => {
    setBusy(true);
    undoDayDraftAction(target)
      .then((result) => {
        setUndoable(!result.ok);
        setNote(result.ok ? "Taken off the calendar." : result.error);
        router.refresh();
      })
      .catch(() => setNote("Could not undo that."))
      .finally(() => setBusy(false));
  };

  return (
    <Card as="section" padding="none" className="px-4 py-3.5">
      <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
        {heading}
      </p>
      {rows.length === 0 ? (
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {learning ?? "Nothing to add: your usual blocks are already on the calendar, or their time has passed."}
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Blocks you planned on at least 4 of your last 6 days like this, sized by how long they
            really take.
          </p>
          <ul className="mt-3">
            {rows.map((row, index) => (
              <li
                key={`${row.title}-${row.window}`}
                className="flex items-baseline justify-between gap-3 py-1.5"
                style={index > 0 ? { borderTop: "1px solid var(--border-faint)" } : undefined}
              >
                <span className="min-w-0 truncate text-[0.875rem]" style={{ color: "var(--text)" }}>
                  {row.title}
                </span>
                <span className="shrink-0 text-right text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }}>
                  {row.window} · {row.length}
                  {row.shifted ? " · later than usual" : ""}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-ink h-9 px-3.5 text-[0.8125rem]" disabled={busy} onClick={add}>
              {busy ? "Adding…" : `Add these to ${target}`}
            </button>
            <Link href={calendarHref} className="btn-ghost h-9 px-3 text-[0.8125rem]">
              Open calendar
            </Link>
          </div>
        </>
      )}
      {leftOut ? (
        <p className="mt-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }} data-testid="usual-day-left-out">
          {leftOut}
        </p>
      ) : null}
      {note ? (
        <p className="mt-2 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}{" "}
          {undoable ? (
            <button type="button" className="font-semibold underline" disabled={busy} onClick={undo}>
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </Card>
  );
}
