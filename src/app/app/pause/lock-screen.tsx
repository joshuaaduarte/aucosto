"use client";

// The locked screen (src/lib/app-lock.ts): the tasks that unlock the app, or
// the running timer, and no "Open" button. Once minutes are earned the same
// screen offers to open it. The emergency unlock waits a minute first; leaving
// the screen starts that wait over.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LOCK_EMERGENCY_MINUTES, LOCK_EMERGENCY_WAIT_SECONDS } from "@/lib/app-lock";
import { completeDoItemAction, startDoItemTimerAction } from "../do/actions";
import { stopEntry } from "../time/actions";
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
}: {
  app: string;
  link: string | null;
  locked: boolean;
  /** Locked by a running Dash or work timer. */
  focus: boolean;
  tasks: Task[];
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

  const done = (task: Task) =>
    run(async () => {
      await completeDoItemAction(taskForm(task.id));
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

  return (
    <div className="space-y-5">
      {tasks.length > 0 ? (
        <ul className="space-y-2 text-left" data-testid="lock-tasks">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="rounded-lg border px-4 py-3"
              style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
            >
              <p
                className="text-[1rem] font-semibold"
                style={{
                  color: task.done ? "var(--text-faint)" : "var(--text)",
                  textDecoration: task.done ? "line-through" : undefined,
                }}
              >
                {task.title}
              </p>
              {task.done ? null : (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="btn-ink flex-1 justify-center py-2.5"
                    onClick={() => start(task)}
                    disabled={pending}
                  >
                    Start it
                  </button>
                  <button
                    type="button"
                    className="btn-ghost flex-1 justify-center py-2.5"
                    onClick={() => done(task)}
                    disabled={pending}
                  >
                    It&apos;s done
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {locked ? null : (
        <button
          type="button"
          className="btn-ink w-full justify-center py-3 text-[1rem]"
          onClick={openApp}
          data-testid="lock-open"
        >
          Open {app}
        </button>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          className={`${focus ? "btn-ink py-3" : "btn-ghost"} flex-1 justify-center`}
          onClick={() => router.replace("/app")}
          disabled={pending}
          data-testid="lock-leave"
        >
          {focus ? "Back to it" : "Go to Today"}
        </button>
        {focus ? (
          <button type="button" className="btn-ghost flex-1 justify-center" onClick={stopTimer} disabled={pending}>
            Stop the timer
          </button>
        ) : null}
      </div>

      {locked ? (
        left === null ? (
          <button
            type="button"
            className="text-[0.8125rem] underline underline-offset-2"
            style={{ color: "var(--text-faint)" }}
            onClick={() => setLeft(LOCK_EMERGENCY_WAIT_SECONDS)}
            data-testid="lock-emergency"
          >
            Emergency unlock
          </button>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              className="btn-ghost w-full justify-center text-[0.875rem]"
              onClick={unlock}
              disabled={left > 0 || pending}
              data-testid="lock-emergency-open"
            >
              {left > 0 ? `Emergency unlock in ${left}s` : `Open ${app} for ${LOCK_EMERGENCY_MINUTES} min`}
            </button>
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              It shows up in tonight&apos;s check-in.
            </p>
          </div>
        )
      ) : null}

      {note ? (
        <p className="text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
