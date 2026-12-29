"use client";

// The locked screen's choices (src/lib/app-lock.ts): the tasks that unlock the
// app (tap the circle when it's done, again to undo; Start runs a timer on it),
// or the running timer, and no "Open" button. Once minutes are earned the same
// screen offers to open it. The emergency unlock waits a minute first; leaving
// the screen starts that wait over.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TaskCheck, TaskRow } from "@/components/ui";
import { LOCK_EMERGENCY_MINUTES, LOCK_EMERGENCY_WAIT_SECONDS } from "@/lib/app-lock";
import { completeDoItemAction, reopenDoItemAction, startDoItemTimerAction } from "../do/actions";
import { stopEntry } from "../time/actions";
import type { PickOffer } from "@/lib/better-picks";
import { PickOfferRow } from "./pick-offer";
import { emergencyUnlockAction, leftAppForPauseAction } from "../_components/phone-nudge-actions";

type Task = { id: string; title: string; done: boolean };

function taskForm(id: string): FormData {
  const form = new FormData();
  form.set("id", id);
  return form;
}

export function LockScreen({
  app,
  link,
  locked,
  focus,
  tasks,
  offers,
}: {
  app: string;
  link: string | null;
  locked: boolean;
  /** Locked by a running Dash or work timer. */
  focus: boolean;
  tasks: Task[];
  /** Something to watch or read while the app stays shut. */
  offers: PickOffer[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  /** Seconds left of the emergency wait; null until asked for. */
  const [left, setLeft] = useState<number | null>(null);

  // Being here means the app was left: end its session once.
  useEffect(() => {
    void leftAppForPauseAction(app);
  }, [app]);

  useEffect(() => {
    if (left === null || left <= 0) return;
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  const run = (work: () => Promise<void>) =>
    startTransition(async () => {
      setNote(null);
      try {
        await work();
      } catch {
        setNote("That didn't save. Try again.");
      }
    });

  const openApp = () => {
    if (link) window.location.href = link;
    else setNote(`OK. ${app} opens now.`);
  };

  const toggle = (task: Task) =>
    run(async () => {
      if (task.done) await reopenDoItemAction(taskForm(task.id));
      else await completeDoItemAction(taskForm(task.id));
      router.refresh();
    });

  const start = (task: Task) =>
    run(async () => {
      await startDoItemTimerAction(taskForm(task.id));
      router.replace("/app");
    });

  const stopTimer = () =>
    run(async () => {
      await stopEntry();
      router.refresh();
    });

  const unlock = () =>
    run(async () => {
      const result = await emergencyUnlockAction(app);
      if (!result.ok) {
        setNote(result.error);
        return;
      }
      openApp();
    });

  const next = tasks.find((task) => !task.done);
  return (
    <div className="space-y-2.5">
      {tasks.length > 0 ? (
        <ul
          className="divide-y overflow-hidden rounded-xl border text-left [&>li]:border-[var(--border-soft)]"
          style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
          data-testid="lock-tasks"
        >
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 py-3 pl-4 pr-3">
              <TaskCheck
                checked={task.done}
                onClick={() => toggle(task)}
                disabled={pending}
                aria-label={task.done ? `${task.title}: done. Undo` : `Mark ${task.title} done`}
                data-testid="lock-check"
              />
              <TaskRow
                className="min-w-0 flex-1"
                done={task.done}
                clampTitle={2}
                title={task.title}
              />
              {task.done ? null : (
                <button
                  type="button"
                  className={`${task === next ? "btn-ink" : "btn-ghost border"} shrink-0 justify-center px-4`}
                  style={task === next ? undefined : { borderColor: "var(--border)" }}
                  onClick={() => start(task)}
                  disabled={pending}
                  aria-label={`Start ${task.title}`}
                  data-testid="lock-start"
                >
                  Start
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <PickOfferRow
        offers={offers}
        disabled={pending}
        onChoose={(pick) => router.replace(`/app/picks/${encodeURIComponent(pick.id)}`)}
      />

      {locked ? null : (
        <button
          type="button"
          className="btn-ink h-auto w-full justify-center py-4 text-[1.125rem]"
          onClick={openApp}
          data-testid="lock-open"
        >
          Open {app}
        </button>
      )}

      <button
        type="button"
        className={`${focus ? "btn-ink h-auto py-4 text-[1.125rem]" : "btn-ghost py-3"} w-full justify-center`}
        onClick={() => router.replace("/app")}
        disabled={pending}
        data-testid="lock-leave"
      >
        {focus ? "Back to it" : "Go to Today"}
      </button>
      {focus ? (
        <button type="button" className="btn-ghost w-full justify-center py-3" onClick={stopTimer} disabled={pending}>
          Stop the timer
        </button>
      ) : null}

      {locked ? (
        <div className="flex min-h-12 flex-col items-center justify-center">
          {left === null ? (
            <button
              type="button"
              className="min-h-11 px-4 text-[0.75rem] underline underline-offset-4"
              style={{ color: "var(--text-faint)" }}
              onClick={() => setLeft(LOCK_EMERGENCY_WAIT_SECONDS)}
              data-testid="lock-emergency"
            >
              Emergency unlock
            </button>
          ) : left > 0 ? (
            <p className="text-[0.8125rem] tabular" style={{ color: "var(--text-faint)" }} data-testid="lock-emergency-wait">
              Emergency unlock in {left}s. It shows up in tonight&apos;s check-in.
            </p>
          ) : (
            <button
              type="button"
              className="min-h-11 px-4 text-[0.8125rem] underline underline-offset-4"
              style={{ color: "var(--text-muted)" }}
              onClick={unlock}
              disabled={pending}
              data-testid="lock-emergency-open"
            >
              Open {app} for {LOCK_EMERGENCY_MINUTES} min
            </button>
          )}
        </div>
      ) : null}

      {note ? (
        <p className="text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
