"use client";

// "<Name>'s share" at the top of Home: the chores one person fully owns and
// the every-two-weeks "Plan a date". Both people see it; only the owner gets
// the buttons. Rules in src/lib/home.ts (personShare).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addDateChore } from "../actions";

export type ShareRow = { id: string; title: string; due: string; overdue: boolean };

export function ShareCard({
  heading,
  rows,
  date,
  needMore,
  canEdit,
}: {
  heading: string;
  rows: ShareRow[];
  date: ShareRow | null;
  needMore: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addDate = () => {
    setBusy(true);
    setError(null);
    void addDateChore().then((result) => {
      setBusy(false);
      if (result && !result.ok) setError(result.error);
      else router.refresh();
    });
  };

  const all = date ? [...rows, date] : rows;
  return (
    <section
      className="rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="home-share"
    >
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
        {heading}
      </p>
      {all.length > 0 ? (
        <ul className="mt-1.5 space-y-1">
          {all.map((row) => (
            <li key={row.id} className="flex items-baseline justify-between gap-3 text-[0.9rem]">
              <span style={{ color: "var(--text)" }}>{row.title}</span>
              <span
                className="shrink-0 text-[0.75rem] tabular"
                style={{ color: row.overdue ? "var(--attention)" : "var(--text-faint)" }}
              >
                {row.due}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit && needMore > 0 ? (
        <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {all.length === 0 ? "Nothing here yet. " : ""}Pick {needMore === 1 ? "one more chore" : `${needMore} chores`} that
          are fully yours: open each under Chores and set yourself as the one who does it (no rotating).
        </p>
      ) : null}
      {canEdit && !date ? (
        <button
          type="button"
          className="btn-ghost mt-2 h-9 px-3 text-[0.8125rem]"
          onClick={addDate}
          disabled={busy}
          data-testid="home-share-date"
        >
          Add &quot;Plan a date&quot; every 2 weeks
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-[0.8125rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
