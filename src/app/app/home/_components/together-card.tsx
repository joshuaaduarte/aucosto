"use client";

// "Something new together" on Home: one idea you haven't done, a list you
// both add to, and what you've tried. Rules: src/lib/together.ts.

import { useState, type ReactNode } from "react";
import { SectionLabel } from "@/components/ui";
import { TOGETHER_MAX, type TogetherView } from "@/lib/together";
import { useSave } from "../../_components/use-save";
import { addTogetherAction, didTogetherAction, removeTogetherAction, undoTogetherAction } from "../together-actions";

const DONE_SHOWN = 5;

export function TogetherCard({ view, why }: { view: TogetherView; why: ReactNode }) {
  const { busy, save } = useSave();
  const [at, setAt] = useState(0);
  const [text, setText] = useState("");
  const idea = view.open.length > 0 ? view.open[at % view.open.length]! : null;
  const own = view.open.filter((row) => row.id !== null);

  return (
    <section
      className="space-y-3 rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="home-together"
    >
      <div>
        <SectionLabel>Something new together</SectionLabel>
        <p className="mt-1.5 text-[1rem] font-medium [overflow-wrap:anywhere]" style={{ color: "var(--text)" }} data-testid="together-idea">
          {idea ? idea.text : "You've done them all. Add the next one below."}
        </p>
      </div>
      {idea ? (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="btn-ink"
            disabled={busy}
            onClick={() =>
              void save(
                () => didTogetherAction(idea),
                "Nice. That one's done.",
                (result) => undoTogetherAction({ id: result.id, suggested: idea.id === null }),
              )
            }
          >
            We did it
          </button>
          {view.open.length > 1 ? (
            <button type="button" className="btn-ghost" onClick={() => setAt(at + 1)}>
              Another one
            </button>
          ) : null}
        </div>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void save(() => addTogetherAction({ text }), "Added for both of you").then((saved) => saved && setText(""));
        }}
      >
        <input
          className="field min-w-0 flex-1"
          value={text}
          maxLength={TOGETHER_MAX}
          placeholder="Something you'd both like to try"
          aria-label="Something to try together"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn-ghost shrink-0" disabled={busy || !text.trim()}>
          Add
        </button>
      </form>
      {own.length > 0 ? (
        <ul className="space-y-1">
          {own.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 text-[0.875rem]">
              <span className="min-w-0 [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
                {row.text}
              </span>
              <button
                type="button"
                className="btn-ghost shrink-0"
                disabled={busy}
                aria-label={`Remove ${row.text}`}
                onClick={() => void save(() => removeTogetherAction(row.id), "Removed", () => addTogetherAction({ id: row.id!, text: row.text }))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {view.done.length > 0 ? (
        <p className="text-[0.8125rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
          Done together: {view.done.slice(0, DONE_SHOWN).map((row) => row.text).join(", ")}
          {view.done.length > DONE_SHOWN ? ` and ${view.done.length - DONE_SHOWN} more` : ""}
        </p>
      ) : null}
      {why}
    </section>
  );
}
