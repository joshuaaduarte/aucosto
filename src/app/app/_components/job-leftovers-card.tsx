"use client";

// "Lucid is done. 4 of its tasks still open." Shown on Today once the last
// day has passed. The titles are listed up front; one tap moves them to
// Someday, and the usual tidy line then shows them with Undo for a week.
// Rules in src/lib/job-switch.ts.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TaskMeta, TaskRow } from "@/components/ui";
import { laneWord, type TidyLane } from "@/lib/do-tidy";
import { moveJobLeftoversAction, snoozeJobLeftoversAction } from "../work/actions";

export function JobLeftoversCard({
  job,
  rows,
}: {
  job: string;
  rows: Array<{ id: string; title: string; lane: TidyLane }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setBusy(true);
    setError(null);
    action()
      .then((result) => {
        if (!result.ok) setError(result.error);
        router.refresh();
      })
      .catch(() => setError("That didn't save. Try again."))
      .finally(() => setBusy(false));
  };

  return (
    <div>
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        These came from {job}. Move them to Someday so they stop showing up; nothing is deleted.
      </p>
      <ul className="mt-2">
        {rows.map((row) => (
          <li key={row.id} style={{ borderTop: "1px solid var(--border-faint)" }}>
            <TaskRow size="sm" className="py-1.5" title={row.title} meta={<TaskMeta>{laneWord(row.lane)}</TaskMeta>} />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          className="btn-ink h-8 px-3 text-[0.75rem]"
          disabled={busy}
          onClick={() => run(() => moveJobLeftoversAction(rows.map((row) => row.id)))}
        >
          {busy ? "Saving…" : `Move ${rows.length} to Someday`}
        </button>
        <button
          type="button"
          className="btn-ghost h-8 px-2.5 text-[0.75rem]"
          disabled={busy}
          onClick={() => run(snoozeJobLeftoversAction)}
        >
          Not now
        </button>
      </div>
      {error ? (
        <p className="mt-1 text-[0.75rem]" role="status" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
