"use client";

// The lines that come back on the pause screen: ones saved here, plus
// @insight notes from anywhere (src/lib/own-lines.ts).

import { useState, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { OWN_LINE_MAX } from "@/lib/own-lines";
import { useSave } from "../../_components/use-save";
import { addOwnLineAction, removeOwnLineAction } from "../own-lines-actions";

export type OwnLineView = { id: string; text: string; day: string; occurredAt: string; /** Null when it lives in a note elsewhere. */ removeId: string | null };

const SHOWN = 6;

export function OwnLinesCard({ lines, why }: { lines: OwnLineView[]; why: ReactNode }) {
  const { busy, save } = useSave();
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  return (
    <Card as="section" className="space-y-3" data-testid="own-lines">
      <div>
        <h2 className="text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
          Your own lines
        </h2>
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          A lesson, or a line from a book. They take turns with the quotes on the pause screen.
        </p>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void save(() => addOwnLineAction({ text }), "Saved. It'll come back when you pause.").then((saved) => saved && setText(""));
        }}
      >
        <input
          className="field min-w-0 flex-1"
          value={text}
          maxLength={OWN_LINE_MAX}
          placeholder="The first ten minutes are the hard part"
          aria-label="A line to keep"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn-ink shrink-0" disabled={busy || !text.trim()}>
          Save
        </button>
      </form>
      {lines.length > 0 ? (
        <ul className="divide-y">
          {(all ? lines : lines.slice(0, SHOWN)).map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-3 py-2" style={{ borderColor: "var(--border-faint)" }}>
              <p className="min-w-0 text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
                {line.text}
                <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  {line.day}
                  {line.removeId ? "" : " · from a note"}
                </span>
              </p>
              {line.removeId ? (
                <button
                  type="button"
                  className="btn-ghost shrink-0"
                  disabled={busy}
                  aria-label={`Remove ${line.text}`}
                  onClick={() =>
                    void save(() => removeOwnLineAction(line.removeId), "Removed", () =>
                      addOwnLineAction({ text: line.text, occurredAt: line.occurredAt }),
                    )
                  }
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!all && lines.length > SHOWN ? (
        <button type="button" className="btn-ghost" onClick={() => setAll(true)}>
          Show all {lines.length}
        </button>
      ) : null}
      {why}
    </Card>
  );
}
