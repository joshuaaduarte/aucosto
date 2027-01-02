"use client";

// A day planned by Aucosto's own rules (src/lib/day-builder.ts): every block
// says why it's there and can be unticked before anything is saved. Used on
// Plan and, flattened, in Today's For you list.

import { useState, type ReactNode } from "react";
import Link from "@/components/app-link";
import type { BuiltDayView } from "@/lib/built-day-view";
import { useSave } from "../_components/use-save";
import { addBuiltDayAction, undoBuiltDaysAction } from "./actions";

export function BuiltDayList({ view, why }: { view: BuiltDayView; why?: ReactNode }) {
  const { busy, save } = useSave();
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const isPicked = (row: BuiltDayView["rows"][number]) => changed[row.key] ?? row.picked;
  const picked = view.rows.filter(isPicked);

  const add = () =>
    save(
      () =>
        addBuiltDayAction({
          day: view.day,
          rows: picked.map(({ title, startIso, endIso, taskId }) => ({ title, startIso, endIso, taskId })),
          offered: view.rows.map((row) => row.key),
          skipped: view.rows.filter((row) => row.picked && !isPicked(row)).map((row) => row.key),
        }),
      `Added ${picked.length} ${picked.length === 1 ? "block" : "blocks"} to ${view.name}.`,
      () => undoBuiltDaysAction([view.day]),
    );

  return (
    <div data-testid="built-day">
      {view.rows.length === 0 ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {view.empty}
        </p>
      ) : (
        <ul>
          {view.rows.map((row, index) => (
            <li key={row.key} style={index > 0 ? { borderTop: "1px solid var(--border-faint)" } : undefined}>
              <label className="flex min-h-[2.75rem] cursor-pointer items-start gap-3 py-2">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ accentColor: "var(--text)" }}
                  checked={isPicked(row)}
                  disabled={busy}
                  onChange={(event) => {
                    const { checked } = event.target;
                    setChanged((current) => ({ ...current, [row.key]: checked }));
                  }}
                />
                <span className="tabular w-[4.25rem] shrink-0 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  {row.time}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className="block text-[0.875rem] [overflow-wrap:anywhere]"
                    style={{ color: isPicked(row) ? "var(--text)" : "var(--text-faint)" }}
                  >
                    {row.title}
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {row.why}
                  </span>
                </span>
                <span className="tabular shrink-0 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                  {row.length}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {view.leftOut.length > 0 ? (
        <div className="mt-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          <p className="font-medium">Didn&apos;t fit</p>
          <ul>
            {view.leftOut.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.notes.map((note) => (
        <p key={note} className="mt-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ))}
      {view.rows.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-ink h-9 px-3.5 text-[0.8125rem]"
            disabled={busy || picked.length === 0}
            onClick={add}
          >
            {busy ? "Adding…" : picked.length === 0 ? "Tick a block to add it" : `Add ${picked.length} to ${view.name}`}
          </button>
          <Link href={`/app/calendar?view=1d&day=${view.day}`} className="btn-ghost h-9 px-3 text-[0.8125rem]">
            Open calendar
          </Link>
          {why}
        </div>
      ) : null}
    </div>
  );
}
