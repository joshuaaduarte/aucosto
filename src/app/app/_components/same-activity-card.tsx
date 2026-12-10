"use client";

// "Is 'Drive to Lucid' the same as 'Commute to Lucid'?" One question at a
// time, on Today in the evening and on the Time page. "Same" joins the two
// names so they share one history (nothing is renamed); "Not the same" means
// the pair is never asked about again. A join can be undone right here.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AliasSuggestion } from "@/lib/activity-names";
import {
  declineActivityJoinAction,
  joinActivityNamesAction,
  unjoinActivityNameAction,
} from "./activity-names-actions";

type Joined = { fromLabel: string; intoLabel: string; measured: number; needed: number };

export function SameActivityCard({
  suggestions,
  variant = "hub",
}: {
  suggestions: AliasSuggestion[];
  variant?: "hub" | "page";
}) {
  const router = useRouter();
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [joined, setJoined] = useState<Joined | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = suggestions.find((row) => !answered.has(row.fromKey)) ?? null;
  if (!current && !joined) return null;

  async function run(work: () => Promise<{ ok: boolean; error?: string }>, after: () => void) {
    setPending(true);
    setError(null);
    try {
      const result = await work();
      if (result.ok) {
        after();
        router.refresh();
      } else {
        setError(result.error ?? "That did not work.");
      }
    } catch {
      setError("That did not work.");
    } finally {
      setPending(false);
    }
  }

  function same(row: AliasSuggestion) {
    let outcome: Joined | null = null;
    void run(
      async () => {
        const result = await joinActivityNamesAction(row.fromLabel, row.intoLabel);
        if (result.ok) {
          outcome = {
            fromLabel: row.fromLabel,
            intoLabel: result.intoLabel,
            measured: result.measured,
            needed: result.needed,
          };
        }
        return result;
      },
      () => {
        setAnswered((prev) => new Set([...prev, row.fromKey]));
        setJoined(outcome);
      },
    );
  }

  function notSame(row: AliasSuggestion) {
    void run(
      () => declineActivityJoinAction(row.fromLabel, row.intoLabel),
      () => {
        setAnswered((prev) => new Set([...prev, row.fromKey]));
        setJoined(null);
      },
    );
  }

  function undo(row: Joined) {
    void run(
      () => unjoinActivityNameAction(row.fromLabel),
      () => setJoined(null),
    );
  }

  const shell =
    variant === "page" ? "rounded-md border px-4 py-3" : "fade-in rounded-lg border px-4 py-3";

  return (
    <section
      className={shell}
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
      aria-label="Same activity?"
    >
      {joined ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Joined. “{joined.intoLabel}” now has {joined.measured} counted{" "}
            {joined.measured === 1 ? "session" : "sessions"}
            {joined.needed > 0 ? `, ${joined.needed} more until its usual length shows.` : "."}
          </p>
          <button
            type="button"
            className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
            disabled={pending}
            onClick={() => undo(joined)}
          >
            Undo
          </button>
        </div>
      ) : null}
      {current ? (
        <div className={joined ? "mt-2" : undefined}>
          <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
            Is “{current.fromLabel}” the same as “{current.intoLabel}”?
          </p>
          <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Same means they share one history, so the app learns how long it takes sooner.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ink h-9 px-3.5 text-[0.8125rem]"
              disabled={pending}
              onClick={() => same(current)}
            >
              Same
            </button>
            <button
              type="button"
              className="btn-ghost h-9 px-3 text-[0.8125rem]"
              disabled={pending}
              onClick={() => notSame(current)}
            >
              Not the same
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="mt-1.5 text-[0.75rem]" role="alert" style={{ color: "var(--attention)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
