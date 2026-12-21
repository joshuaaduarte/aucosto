"use client";

// "Tell Aucosto" in the "+" sheet: type (or dictate) what happened in plain
// words, Claude reads it into rows, untick anything wrong, then Add. Nothing
// is written until Add; each row lands through the audited assistant gate and
// can be undone from Today's "Added for you today" card.

import { useState, useTransition } from "react";
import { TaskCheck } from "@/components/ui";
import type { TellRow } from "@/lib/tell-aucosto";
import type { UndoToastState } from "../finance/_components/undo-toast";
import { readTellAction, saveTellAction } from "./tell-actions";

type Read = { rows: TellRow[]; skipped: string[]; unclear: string | null };

export function TellPanel({ initialText, onDone }: { initialText?: string; onDone: (toast: UndoToastState) => void }) {
  const [text, setText] = useState(initialText ?? "");
  const [read, setRead] = useState<Read | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [reading, startRead] = useTransition();
  const [saving, startSave] = useTransition();

  const runRead = () => {
    setError(null);
    startRead(async () => {
      const result = await readTellAction(text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOff(new Set());
      setRead({ rows: result.rows, skipped: result.skipped, unclear: result.unclear });
    });
  };

  const kept = read ? read.rows.filter((row) => !off.has(row.id)) : [];

  const save = () => {
    setError(null);
    startSave(async () => {
      const result = await saveTellAction(
        kept.map((row) => ({ action: row.action, input: row.input })),
        text,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.failed.length > 0 && result.saved === 0) {
        setError(result.failed[0] ?? "Couldn't add those.");
        return;
      }
      const more = result.failed.length ? ` ${result.failed.length} couldn't be added.` : "";
      onDone({ id: Date.now(), message: `Added ${result.saved}. Undo any of them from Today.${more}` });
    });
  };

  if (!read) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim().length >= 3) runRead();
        }}
        className="space-y-3"
      >
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Walked Arlo 7 to 7:30, Dash till 9, did journal, need milk and eggs"
          aria-label="What happened?"
          className="field w-full resize-none"
        />
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Claude reads it. Nothing is saved until you tap Add.
          </p>
          <button type="submit" disabled={reading || text.trim().length < 3} className="btn-ink">
            {reading ? "Reading…" : "Read it"}
          </button>
        </div>
        {error ? (
          <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        “{text.trim().length > 140 ? `${text.trim().slice(0, 139)}…` : text.trim()}”
      </p>
      {read.rows.length > 0 ? (
        <ul className="space-y-1" aria-label="What Claude read">
          {read.rows.map((row) => {
            const on = !off.has(row.id);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() =>
                    setOff((prev) => {
                      const next = new Set(prev);
                      if (next.has(row.id)) next.delete(row.id);
                      else next.add(row.id);
                      return next;
                    })
                  }
                  aria-pressed={on}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[0.875rem] hover:bg-bg-hover"
                  style={{ color: on ? "var(--text)" : "var(--text-faint)" }}
                >
                  <TaskCheck as="span" checked={on} />
                  <span aria-hidden>{row.emoji}</span>
                  <span className="min-w-0 flex-1 break-words">{row.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
          Nothing to add from that.
        </p>
      )}
      {read.unclear || read.skipped.length > 0 ? (
        <div className="space-y-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {read.unclear ? <p>{read.unclear}</p> : null}
          {read.skipped.map((line) => (
            <p key={line}>Left out: {line}</p>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <button type="button" className="btn-ghost" onClick={() => setRead(null)} disabled={saving}>
          Edit note
        </button>
        <button type="button" className="btn-ink ml-auto" disabled={saving || kept.length === 0} onClick={save}>
          {saving ? "Adding…" : `Add ${kept.length}`}
        </button>
      </div>
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
