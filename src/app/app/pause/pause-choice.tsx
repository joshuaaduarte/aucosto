"use client";

// The pause's choices. With a waiting task: "Do 5 min instead" starts a timer
// on it and goes to Today. Always: "Not now" (go to Today) and, once the wait
// is over, "Open anyway", which records a 15-minute pass so the automation
// doesn't bounce back here, then hands over to the app.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerPauseAction, leftAppForPauseAction, startPutOffTaskAction } from "../_components/phone-nudge-actions";
import { PAUSE_PASS_MINUTES, type PutOffTask } from "@/lib/phone-nudges";

export function PauseChoice({
  app,
  link,
  task,
  waitSeconds,
  chosenWatch = false,
}: {
  app: string;
  link: string | null;
  task: PutOffTask | null;
  waitSeconds: number;
  chosenWatch?: boolean;
}) {
  const router = useRouter();
  const [left, setLeft] = useState(waitSeconds);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  // Being here means the app was left: end its session once.
  useEffect(() => {
    void leftAppForPauseAction(app);
  }, [app]);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  const doTask = () =>
    startTransition(async () => {
      if (!task) return;
      const result = await startPutOffTaskAction(app, task.id);
      if (!result.ok) {
        setNote(result.error);
        return;
      }
      router.replace("/app");
    });

  const skip = () =>
    startTransition(async () => {
      await answerPauseAction(app, "skip");
      router.replace("/app");
    });

  const open = () =>
    startTransition(async () => {
      await answerPauseAction(app, "open");
      if (link) window.location.href = link;
      else setNote(`OK. ${app} opens without this pause for ${PAUSE_PASS_MINUTES} minutes.`);
    });

  // A video you picked is rest, not scrolling: open now, no growing wait.
  const openChosen = () =>
    startTransition(async () => {
      await answerPauseAction(app, "open", { chosen: true });
      if (link) window.location.href = link;
      else setNote(`OK. Enjoy the one you picked. ${app} opens without this pause for ${PAUSE_PASS_MINUTES} minutes.`);
    });

  const waiting = left > 0;
  return (
    <div className="space-y-5">
      {task ? (
        <div
          className="rounded-lg border px-4 py-4 text-left"
          style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
          data-testid="pause-task"
        >
          <p className="text-[0.75rem] uppercase tracking-wide" style={{ color: "var(--text-faint)" }}>
            {task.reason}
          </p>
          <p className="mt-1 text-[1.0625rem] font-semibold" style={{ color: "var(--text)" }}>
            {task.title}
          </p>
          <button
            type="button"
            className="btn-ink mt-3 w-full justify-center py-3 text-[1rem]"
            onClick={doTask}
            disabled={pending}
            data-testid="pause-do-task"
          >
            Do 5 min instead
          </button>
        </div>
      ) : null}
      <div className="space-y-2">
        {chosenWatch ? (
          <button
            type="button"
            className="btn-ghost w-full justify-center py-2.5 text-[0.9375rem]"
            onClick={openChosen}
            disabled={pending}
            data-testid="pause-chosen"
          >
            I picked a video, open it
          </button>
        ) : null}
        <div
          aria-hidden
          className="mx-auto h-1.5 w-40 overflow-hidden rounded-full"
          style={{ background: "var(--border-faint)" }}
        >
          <div
            className="h-full rounded-full transition-[width] duration-1000 ease-linear"
            style={{
              width: `${((waitSeconds - left) / Math.max(1, waitSeconds)) * 100}%`,
              background: "var(--text-faint)",
            }}
          />
        </div>
        {task ? null : (
          <button
            type="button"
            className="btn-ink w-full justify-center py-3 text-[1rem]"
            onClick={skip}
            disabled={pending}
            data-testid="pause-skip"
          >
            Don&apos;t open {app}
          </button>
        )}
        <div className="flex gap-2">
          {task ? (
            <button
              type="button"
              className="btn-ghost flex-1 justify-center text-[0.875rem]"
              onClick={skip}
              disabled={pending}
              data-testid="pause-skip"
            >
              Not now
            </button>
          ) : null}
          <button
            type="button"
            className="btn-ghost flex-1 justify-center text-[0.875rem]"
            onClick={open}
            disabled={waiting || pending}
            data-testid="pause-open"
          >
            {waiting ? `Open ${app} in ${left}s` : `Open ${app}`}
          </button>
        </div>
      </div>
      {note ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
