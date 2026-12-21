"use client";

// "Filled in for you" — what changed without a tap: a timer stopped at the
// minute you drove off, a drive logged, a forgotten timer that ran long with
// no answer stopped at its planned end (src/lib/timer-autostop.ts). Each line
// has Undo (a stopped timer goes back to running from its original start).
// Rows hide locally on undo, and no transition wraps the refresh (on the hub
// that left buttons stuck).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { resumePhoneChangeAction, undoPhoneChangeAction } from "./phone-changes-actions";
import type { PhoneChangeRow } from "./phone-changes-data";

const COLLAPSED_ROWS = 4;

export function PhoneChangesCard({ rows }: { rows: PhoneChangeRow[] }) {
  const router = useRouter();
  const [undone, setUndone] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [resumed, setResumed] = useState<Set<string>>(() => new Set());

  const resume = (row: PhoneChangeRow) => {
    setResumed((current) => new Set([...current, row.id]));
    setNote(null);
    const restore = (message: string) => {
      setResumed((current) => {
        const next = new Set(current);
        next.delete(row.id);
        return next;
      });
      setNote(message);
    };
    resumePhoneChangeAction(row.id)
      .then((result) => {
        if (result.ok) setNote("Running again.");
        else restore(result.error);
        router.refresh();
      })
      .catch(() => restore("Could not resume that."));
  };

  const visible = rows.filter((row) => !undone.has(row.id));
  if (visible.length === 0 && !note) return null;
  const shown = expanded ? visible : visible.slice(0, COLLAPSED_ROWS);
  const hiddenCount = visible.length - shown.length;

  const undo = (row: PhoneChangeRow) => {
    setUndone((current) => new Set([...current, row.id]));
    setNote(null);
    const restore = (message: string) => {
      setUndone((current) => {
        const next = new Set(current);
        next.delete(row.id);
        return next;
      });
      setNote(message);
    };
    undoPhoneChangeAction(row.id)
      .then((result) => {
        if (result.ok) setNote("Undone.");
        else restore(result.error);
        router.refresh();
      })
      .catch(() => restore("Could not undo that."));
  };

  return (
    <section
      id="phone-changes"
      className="fade-in-delay-1 rounded-lg border px-4 py-3.5"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
        Filled in for you
      </p>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        From what your iPhone and Mac saw, or timers that ran long with no answer. Undo anything that looks wrong.
      </p>

      {shown.length > 0 ? (
        <ul className="mt-3 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {shown.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[0.875rem]" style={{ color: "var(--text)" }}>
                  {row.text}
                </p>
                <p className="text-[0.75rem] tabular" style={{ color: "var(--text-faint)" }}>
                  {row.meta}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                {row.resume && !resumed.has(row.id) ? (
                  <button
                    type="button"
                    className="btn-ink h-8 px-2.5 text-[0.75rem]"
                    onClick={() => resume(row)}
                  >
                    {row.resume}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                  onClick={() => undo(row)}
                  aria-label={`Undo: ${row.text}`}
                >
                  Undo
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {hiddenCount > 0 ? (
          <button type="button" className="btn-ghost text-[0.8125rem]" onClick={() => setExpanded(true)}>
            Show {hiddenCount} more
          </button>
        ) : (
          <span />
        )}
        {note ? (
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
            {note}
          </p>
        ) : null}
      </div>
    </section>
  );
}
