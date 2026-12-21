"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ACCOUNTED_PCT,
  CHALLENGE_DAYS,
  challengeLine,
  type ChallengeProgress,
} from "@/lib/game";
import { startChallengeAction, stopChallengeAction } from "../streak-actions";

// The small lines under the streak on Today: a milestone on the day it lands,
// finished things vs your usual, the running 7-day challenge (or a way to
// start one) and the household's shared week. Quiet on purpose — each is one
// line of muted text, and none of them ever says something was lost.

const muted = { color: "var(--text-muted)" } as const;
const faint = { color: "var(--text-faint)" } as const;

function ChallengeDots({ days }: { days: ChallengeProgress["days"] }) {
  return (
    <span className="flex items-center gap-0.5" aria-hidden="true">
      {days.map((day) => {
        const base = "inline-block h-2 w-2 rounded-[3px]";
        if (day.state === "done") {
          return <span key={day.key} className={base} style={{ background: "var(--accent)" }} />;
        }
        if (day.state === "open") {
          return (
            <span key={day.key} className={base} style={{ boxShadow: "inset 0 0 0 1.5px var(--accent)" }} />
          );
        }
        // Missed and still-to-come look the same: a gap is not marked.
        return (
          <span
            key={day.key}
            className={base}
            style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--text-faint) 55%, transparent)" }}
          />
        );
      })}
    </span>
  );
}

function StartChallenge({
  habits,
  onStarted,
}: {
  habits: Array<{ id: string; title: string }>;
  onStarted: (progress: ChallengeProgress | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string>("accounted");
  const [target, setTarget] = useState<number>(CHALLENGE_DAYS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-ghost h-7 rounded-full px-2.5 text-[0.75rem]"
        style={muted}
        data-testid="challenge-open"
      >
        🎯 Start a 7-day challenge
      </button>
    );
  }

  const start = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await startChallengeAction({
        kind: pick === "app" || pick === "accounted" ? pick : "habit",
        habitId: pick === "app" || pick === "accounted" ? null : pick,
        target,
      });
      if (!result.ok) setError(result.error);
      else {
        setOpen(false);
        onStarted(result.progress);
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[0.8125rem]"
      style={{ background: "var(--surface-sunken, color-mix(in srgb, var(--text-faint) 8%, transparent))" }}
      data-testid="challenge-form"
    >
      <span style={muted}>For the next 7 days:</span>
      <select
        className="field h-8 max-w-[14rem] py-0 text-[0.8125rem]"
        value={pick}
        onChange={(e) => setPick(e.target.value)}
        aria-label="What to do"
      >
        <option value="accounted">{ACCOUNTED_PCT}% of the day accounted for</option>
        {habits.map((habit) => (
          <option key={habit.id} value={habit.id}>
            {habit.title}
          </option>
        ))}
        <option value="app">Show up in Aucosto</option>
      </select>
      <select
        className="field h-8 w-auto py-0 text-[0.8125rem]"
        value={target}
        onChange={(e) => setTarget(Number(e.target.value))}
        aria-label="How many days"
      >
        {[3, 4, 5, 6, 7].map((n) => (
          <option key={n} value={n}>
            {n === CHALLENGE_DAYS ? "every day" : `${n} of 7 days`}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={start}
        disabled={pending}
        className="btn-ink h-8 rounded-full px-3 text-[0.8125rem]"
        data-testid="challenge-start"
      >
        {pending ? "…" : "Start"}
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="btn-ghost h-8 rounded-full px-2 text-[0.75rem]"
        style={faint}
      >
        Not now
      </button>
      {error ? (
        <span className="w-full text-[0.75rem]" style={{ color: "var(--attention)" }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function GameLines({
  milestone,
  wins,
  challenge: initialChallenge,
  shared,
  habits,
  canChallenge,
  layout = "stack",
}: {
  /** "inline": one wrapping row (Today's caption under the glance row). */
  layout?: "stack" | "inline";
  milestone: string | null;
  wins: string | null;
  challenge: ChallengeProgress | null;
  shared: string | null;
  habits: Array<{ id: string; title: string }>;
  canChallenge: boolean;
}) {
  const router = useRouter();
  // The hub doesn't always re-render after an action (see the streak line),
  // so the challenge follows the latest tap until the server catches up.
  const [local, setLocal] = useState<{ progress: ChallengeProgress | null } | null>(null);
  const [stopping, setStopping] = useState(false);
  const challenge = local ? local.progress : initialChallenge;
  const finished = challenge && challenge.dayNumber > CHALLENGE_DAYS;

  const stop = async () => {
    if (!challenge || stopping) return;
    setStopping(true);
    try {
      const result = await stopChallengeAction(challenge.challenge.id);
      if (result.ok) {
        setLocal({ progress: null });
        router.refresh();
      }
    } finally {
      setStopping(false);
    }
  };

  return (
    <div
      className={
        layout === "inline"
          ? "flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem]"
          : "space-y-1 text-[0.8125rem]"
      }
      data-testid="game-lines"
    >
      {milestone ? (
        <p className="font-medium" style={{ color: "var(--text)" }} data-testid="game-milestone">
          {milestone}
        </p>
      ) : null}
      {wins ? (
        <p style={muted} data-testid="game-wins">
          {wins}
        </p>
      ) : null}
      {challenge ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="game-challenge">
          <ChallengeDots days={challenge.days} />
          <span style={challenge.status === "won" ? { color: "var(--text)" } : muted}>
            {challengeLine(challenge)}
          </span>
          {finished && canChallenge ? (
            <StartChallenge habits={habits} onStarted={(progress) => setLocal({ progress })} />
          ) : (
            <button
              type="button"
              onClick={stop}
              disabled={stopping}
              className="btn-ghost h-7 rounded-full px-2 text-[0.75rem]"
              style={faint}
              data-testid="challenge-stop"
            >
              {stopping ? "…" : "Stop"}
            </button>
          )}
        </div>
      ) : canChallenge ? (
        <StartChallenge habits={habits} onStarted={(progress) => setLocal({ progress })} />
      ) : null}
      {shared ? (
        <p style={muted} data-testid="game-shared">
          {shared}
        </p>
      ) : null}
    </div>
  );
}
