"use client";

// "Later has grown to 69 tasks." The Later cap offer on the Do page: keep
// the ten touched most recently, move the rest to Someday. A preview first
// ("See them"), nothing moves until "Move N to Someday"; after that the usual
// tidy line shows them with Undo for a week. Rules in src/lib/do-tidy.ts.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TaskRow } from "@/components/ui";
import { applyLaterCapAction, snoozeLaterCapAction } from "./tidy-tasks-actions";

export function LaterCapCard({ keep, rows }: { keep: number; rows: Array<{ id: string; title: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (hidden) return null;

  const apply = () => {
    setBusy(true);
    setError(null);
    applyLaterCapAction()
      .then((result) => {
        if (result.ok) setHidden(true);
        else setError(result.error);
        router.refresh();
      })
      .catch(() => setError("Could not move them."))
      .finally(() => setBusy(false));
  };

  const notNow = () => {
    setHidden(true);
    snoozeLaterCapAction()
      .then(() => router.refresh())
      .catch(() => setHidden(false));
  };

  return (
    <section
      id="later-cap"
      className="fade-in-delay-1 rounded-lg border px-4 py-3"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
            Later has grown to {rows.length + keep} tasks
          </p>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Keep the {keep} you touched most recently and move the other {rows.length} to Someday. Nothing is deleted,
            and tasks with a date or in a Now project stay put.
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            className="btn-ghost h-8 px-2.5 text-[0.75rem]"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide" : "See them"}
          </button>
          <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={notNow} disabled={busy}>
            Not now
          </button>
          <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={apply} disabled={busy}>
            {busy ? "Moving…" : `Move ${rows.length} to Someday`}
          </button>
        </div>
      </div>
      {open ? (
        <ul className="mt-2">
          {rows.map((row) => (
            <li key={row.id} style={{ borderTop: "1px solid var(--border-faint)" }}>
              <TaskRow size="sm" className="py-1.5" title={row.title} />
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="mt-1 text-[0.75rem]" role="status" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
