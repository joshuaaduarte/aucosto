"use client";

// "What comes off?": one thing to park, archive, put off or hand off before
// picking next week's three (src/lib/take-off.ts).

import type { ReactNode } from "react";
import { Card, SectionLabel } from "@/components/ui";
import type { TakeOffKind, TakeOffRow } from "@/lib/take-off";
import { useSave } from "../_components/use-save";
import { takeOffAction, undoTakeOffAction } from "./actions";

const VERB: Record<TakeOffKind, { label: string; done: string }> = {
  project: { label: "Park", done: "Parked" },
  habit: { label: "Archive", done: "Archived" },
  task: { label: "Someday", done: "Moved to Someday" },
};

export function TakeOff({ rows, off, why }: { rows: TakeOffRow[]; off: string[]; why: ReactNode }) {
  const { busy, save } = useSave();
  const take = (row: TakeOffRow, handOff = false) =>
    save(() => takeOffAction({ kind: row.kind, id: row.id, handOff }), handOff ? "Moved to Waiting. Ask someone today." : VERB[row.kind].done, (result) =>
      undoTakeOffAction({ kind: row.kind, id: row.id, was: result.was }),
    );
  return (
    <Card as="section" className="space-y-3" data-testid="review-take-off">
      <div>
        <SectionLabel>Before you add</SectionLabel>
        <h2 className="mt-1 text-[1.125rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
          What comes off?
        </h2>
        <p className="mt-1 text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
          {off.length > 0 ? `Off for next week: ${off.join(", ")}.` : "One is enough. These have been sitting still."}
        </p>
      </div>
      <ul className="divide-y">
        {rows.map((row) => (
          <li
            key={`${row.kind}-${row.id}`}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5"
            style={{ borderColor: "var(--border-faint)" }}
          >
            <div className="min-w-0 flex-1 basis-[7rem]">
              <p className="text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
                {row.title}
              </p>
              <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                {row.why}
              </p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" className="btn-ghost" disabled={busy} aria-label={`${VERB[row.kind].label}: ${row.title}`} onClick={() => void take(row)}>
                {VERB[row.kind].label}
              </button>
              {row.kind === "task" ? (
                <button type="button" className="btn-ghost" disabled={busy} aria-label={`Hand off: ${row.title}`} onClick={() => void take(row, true)}>
                  Hand off
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {why}
    </Card>
  );
}
