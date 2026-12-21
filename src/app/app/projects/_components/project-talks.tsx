"use client";

// Outside conversations on the project page: this week's count, a two-field
// log, and what the last few people said. Off until you pick a number.
// Pending is plain state: a transition around a save sat unfinished until the
// next tap, showing the old count (same as live-shift-line.tsx).

import { useState } from "react";
import { SegmentedButtons } from "@/components/ui";
import { talkCount, type ProjectTalks as Talks } from "@/lib/project-talks";
import { useSettledRefresh } from "../../_components/use-settled-refresh";
import { logTalkAction, removeTalkAction, setTalkGoalAction } from "../talk-actions";

const GOALS = [0, 1, 2, 3, 5].map((n) => ({ value: String(n), label: n === 0 ? "Off" : String(n) }));

export function ProjectTalks({ projectId, talks }: { projectId: string; talks: Talks }) {
  const [who, setWho] = useState("");
  const [learned, setLearned] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const refresh = useSettledRefresh();

  async function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, done?: () => void) {
    setPending(true);
    try {
      const result = await action();
      setError(result.ok ? null : result.error);
      if (result.ok) {
        done?.();
        refresh();
      }
    } catch {
      setError("Could not save that.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="project-talks">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Outside conversations
          </p>
          <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            {talks.goal > 0
              ? `${talkCount(talks)} · ${talks.lastWeek} last week`
              : "Customers, investors, anyone not on the team. How many a week?"}
          </p>
        </div>
        <SegmentedButtons
          aria-label="Conversations a week"
          value={String(talks.goal)}
          onChange={(value) => run(() => setTalkGoalAction({ projectId, perWeek: Number(value) }))}
          options={GOALS}
        />
      </div>

      {talks.goal > 0 ? (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            if (!who.trim()) return;
            run(
              () => logTalkAction({ projectId, who, learned }),
              () => {
                setWho("");
                setLearned("");
              },
            );
          }}
        >
          <input className="field w-full" value={who} maxLength={80} onChange={(e) => setWho(e.target.value)} placeholder="Who" aria-label="Who you talked to" />
          <input
            className="field w-full"
            value={learned}
            maxLength={300}
            onChange={(e) => setLearned(e.target.value)}
            placeholder="What you learned (optional)"
            aria-label="What you learned"
          />
          <button type="submit" className="btn-ink" disabled={pending || !who.trim()}>
            Log it
          </button>
        </form>
      ) : null}
      {error ? (
        <p className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}

      {talks.goal > 0 && talks.recent.length > 0 ? (
        <ul className="space-y-1.5 text-[0.8125rem]">
          {talks.recent.map((talk) => (
            <li key={talk.id} className="flex items-start gap-2">
              <span className="min-w-0 flex-1" style={{ color: "var(--text-muted)" }}>
                <span style={{ color: "var(--text)" }}>{talk.who}</span>
                {` · ${talk.at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                {talk.learned ? ` · ${talk.learned}` : ""}
              </span>
              <button
                type="button"
                className="shrink-0 text-[0.75rem] underline underline-offset-2"
                style={{ color: "var(--text-faint)" }}
                disabled={pending}
                aria-label={`Undo the conversation with ${talk.who}`}
                onClick={() => run(() => removeTalkAction({ projectId, talkId: talk.id }))}
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
