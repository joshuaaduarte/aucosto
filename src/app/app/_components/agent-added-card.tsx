"use client";

// "Added for you today" — what Claude and other agents filed through the
// assistant API today, with a one-tap undo for anything they created. Rows are
// hidden locally on undo so the card updates without waiting for a refresh
// (and no transition wraps the refresh: on the hub that left buttons stuck).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { undoAgentActionAction } from "./agent-added-actions";
import type { AgentAddedRow } from "./agent-added-data";


export function AgentAddedCard({
  rows,
  startExpanded = false,
}: {
  rows: AgentAddedRow[];
  /** Open on the list (Today's "For you" row has already been tapped). */
  startExpanded?: boolean;
}) {
  const router = useRouter();
  const [undone, setUndone] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState(startExpanded);
  const [note, setNote] = useState<string | null>(null);

  const visible = rows.filter((row) => !undone.has(row.id));
  if (visible.length === 0 && !note) return null;
  // One line until opened: this is a receipt to check now and then, not
  // something to read every time Today loads.
  const shown = expanded ? visible : [];

  const undo = (row: AgentAddedRow) => {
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
    undoAgentActionAction(row.id)
      .then((result) => {
        if (result.ok) setNote("Undone.");
        else restore(result.error);
        router.refresh();
      })
      .catch(() => restore("Could not undo that."));
  };

  return (
    <section
      id="agent-added"
      className="fade-in-delay-1 rounded-lg border px-4 py-3.5"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
          Claude added {visible.length} {visible.length === 1 ? "thing" : "things"} today
        </span>
        <span className="shrink-0 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {expanded ? "Hide" : "Review"}
        </span>
      </button>
      {expanded ? (
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Undo anything that looks wrong.
        </p>
      ) : null}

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
              {row.canUndo ? (
                <button
                  type="button"
                  className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
                  onClick={() => undo(row)}
                  aria-label={`Undo: ${row.text}`}
                >
                  Undo
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {note ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
