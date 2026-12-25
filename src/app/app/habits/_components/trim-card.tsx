"use client";

// "13 habits is a lot to keep up with." The trim offer: a preview of what
// would stay and what would be archived, every row switchable, nothing
// changed until "Keep N" is tapped. After a trim, a line with Undo stays for
// a week. Rules in src/lib/habit-trim.ts.

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { splitLeadingEmoji } from "@/lib/habit-templates";
import { trimHeadline, type TrimRow } from "@/lib/habit-trim";
import { applyHabitTrimAction, snoozeHabitTrimAction, undoHabitTrimAction } from "../actions";

const cardStyle = { background: "var(--bg-page)", borderColor: "var(--border-faint)" } as const;

export function HabitTrimCard({ keep, archive, why }: { keep: TrimRow[]; archive: TrimRow[]; why?: ReactNode }) {
  const router = useRouter();
  const rows = [...keep, ...archive];
  const [kept, setKept] = useState<Set<string>>(() => new Set(keep.map((row) => row.id)));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (hidden) return null;

  const toggle = (id: string) =>
    setKept((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const apply = () => {
    setBusy(true);
    setError(null);
    applyHabitTrimAction([...kept])
      .then((result) => {
        if (!result.ok) setError(result.error);
        router.refresh();
      })
      .catch(() => setError("Could not trim the list."))
      .finally(() => setBusy(false));
  };

  const notNow = () => {
    setHidden(true);
    snoozeHabitTrimAction()
      .then(() => router.refresh())
      .catch(() => setHidden(false));
  };

  const archiveCount = rows.length - kept.size;

  // One line until it's wanted: the habits themselves are what the page is for.
  if (!open) {
    return (
      <section
        id="habit-trim"
        className="fade-in-delay-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border px-4 py-2.5"
        style={cardStyle}
      >
        <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
          {rows.length} habits is a lot to keep up with.
        </p>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn-ghost h-8 px-3 text-[0.75rem]" onClick={() => setOpen(true)}>
            Choose a few to keep
          </button>
          <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={notNow}>
            Not now
          </button>
        </div>
      </section>
    );
  }

  return (
    <section id="habit-trim" className="fade-in-delay-1 rounded-lg border px-4 py-3.5" style={cardStyle}>
      <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
        {rows.length} habits is a lot to keep up with
      </p>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        Keep the few that fill themselves or that you still do. The rest are archived with their history, not
        deleted, and one Undo brings them all back. Tap a row to switch it.
      </p>
      {why}
      <ul className="mt-2.5">
        {rows.map((row) => {
          const on = kept.has(row.id);
          const { emoji, rest } = splitLeadingEmoji(row.title);
          return (
            <li key={row.id} style={{ borderTop: "1px solid var(--border-faint)" }}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(row.id)}
                className="flex w-full items-center justify-between gap-3 py-2 text-left"
              >
                <span className="min-w-0">
                  <span
                    className="block truncate text-[0.875rem] font-medium"
                    style={{ color: on ? "var(--text)" : "var(--text-muted)" }}
                  >
                    {emoji ? `${emoji} ` : ""}
                    {rest}
                  </span>
                  <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    {row.why}
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium"
                  style={{
                    borderColor: on ? "var(--accent)" : "var(--border-faint)",
                    color: on ? "var(--text)" : "var(--text-faint)",
                  }}
                >
                  {on ? "Keep" : "Archive"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-ink h-9 px-4 text-[0.8125rem]"
          disabled={busy || kept.size === 0 || archiveCount === 0}
          onClick={apply}
        >
          {busy ? "Trimming…" : `Keep ${kept.size}, archive ${archiveCount}`}
        </button>
        <button type="button" className="btn-ghost h-9 px-3 text-[0.75rem]" onClick={notNow} disabled={busy}>
          Not now
        </button>
        {error ? (
          <span className="text-[0.75rem]" role="status" style={{ color: "var(--attention)" }}>
            {error}
          </span>
        ) : null}
      </div>
    </section>
  );
}

export function HabitTrimNotice({ eventId, titles }: { eventId: string; titles: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const undo = () => {
    setBusy(true);
    undoHabitTrimAction(eventId)
      .then((result) => {
        setNote(result.ok ? null : result.error);
        router.refresh();
      })
      .catch(() => setNote("Could not bring them back."))
      .finally(() => setBusy(false));
  };

  return (
    <section
      id="habit-trim"
      className="fade-in-delay-1 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3"
      style={cardStyle}
    >
      <div className="min-w-0">
        <p className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
          {trimHeadline(titles.length)}
        </p>
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {note ?? `${titles.join(", ")}. Their history is kept, and each can be reopened below.`}
        </p>
      </div>
      <button type="button" className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]" onClick={undo} disabled={busy}>
        Undo
      </button>
    </section>
  );
}
