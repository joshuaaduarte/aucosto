"use client";

// "12 old tasks moved to Later." The daily sink moved tasks nobody touched in
// a month (or three) down a lane. Shown on the hub and the Do page for a week:
// "See them" lists the titles (each can go back on its own), "Undo" moves the
// whole batch back, "OK" hides the line. No transition wraps the refresh (on
// the hub that left buttons stuck).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TaskMeta, TaskRow } from "@/components/ui";
import { laneWord, tidyHeadline, type TidyLane } from "@/lib/do-tidy";
import { dismissTidyAction, undoTidyAction } from "./tidy-tasks-actions";

export type TidyCardRow = { id: string; title: string; from: TidyLane; to: TidyLane };

export function TidyTasksCard({
  eventId,
  rows,
  job = null,
}: {
  eventId: string;
  rows: TidyCardRow[];
  /** Set when these were left over from a job, not stale. */
  job?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [back, setBack] = useState<Set<string>>(() => new Set());
  const [hidden, setHidden] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const visible = rows.filter((row) => !back.has(row.id));
  if (hidden || (visible.length === 0 && !note)) return null;

  const moveBack = (ids: string[] | undefined) => {
    const targets = ids ?? visible.map((row) => row.id);
    setBack((current) => new Set([...current, ...targets]));
    setNote(null);
    undoTidyAction(eventId, ids)
      .then((result) => {
        if (result.ok) {
          setNote(
            ids
              ? "Moved back."
              : `Moved ${result.moved} task${result.moved === 1 ? "" : "s"} back.`,
          );
        } else {
          setBack((current) => {
            const next = new Set(current);
            for (const id of targets) next.delete(id);
            return next;
          });
          setNote(result.error);
        }
        router.refresh();
      })
      .catch(() => setNote("Could not move them back."));
  };

  const dismiss = () => {
    setHidden(true);
    dismissTidyAction(eventId)
      .then(() => router.refresh())
      .catch(() => setHidden(false));
  };

  return (
    <section
      id="tidy-tasks"
      className="fade-in-delay-1 rounded-lg border px-4 py-3"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
            {visible.length > 0 ? tidyHeadline(visible) : "Old tasks"}
          </p>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {visible.length > 0
              ? job
                ? `Left over from ${job}, so they moved off your list.`
                : "Nobody touched them for a while, so they moved down to keep your list short."
              : note}
          </p>
        </div>
        {visible.length > 0 ? (
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              className="btn-ghost h-8 px-2.5 text-[0.75rem]"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? "Hide" : "See them"}
            </button>
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={() => moveBack(undefined)}>
              Undo
            </button>
            <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={dismiss}>
              OK
            </button>
          </div>
        ) : null}
      </div>

      {open && visible.length > 0 ? (
        <ul className="mt-2 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {visible.map((row) => (
            <TaskRow
              key={row.id}
              as="li"
              size="sm"
              className="justify-between gap-3 py-1.5"
              title={row.title}
              meta={
                <TaskMeta>
                  {laneWord(row.from)} → {laneWord(row.to)}
                </TaskMeta>
              }
              trailing={
                <button
                  type="button"
                  className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
                  onClick={() => moveBack([row.id])}
                  aria-label={`Move ${row.title} back to ${laneWord(row.from)}`}
                >
                  Back to {laneWord(row.from)}
                </button>
              }
            />
          ))}
        </ul>
      ) : null}

      {note && visible.length > 0 ? (
        <p className="mt-1 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </section>
  );
}
