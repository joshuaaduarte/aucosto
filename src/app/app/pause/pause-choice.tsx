"use client";

// The pause: Mini Josh in a ring that fills while the wait runs, one plain
// fact, and the choices at the bottom. "Don't open" is the big one and ends on
// a short closing screen instead of dropping him into another page to browse.
// Opening means picking 5, 10 or 15 minutes; the pick is the pass, and the
// phone says when it's up (src/lib/pause-screen.ts).

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { answerPauseAction, leftAppForPauseAction, startPutOffTaskAction } from "../_components/phone-nudge-actions";
import type { PutOffTask } from "@/lib/phone-nudges";
import { PASS_CHOICES, pauseTallyLine } from "@/lib/pause-screen";
import type { PickOffer } from "@/lib/better-picks";
import { holdPause, pauseOutcome } from "../_components/pause-check";
import { choosePickInsteadAction } from "../picks/actions";
import { FaceRing } from "./pause-frame";
import { PickOfferRow } from "./pick-offer";

/** Away this long, the question is stale: go to Today on return. */
const STALE_MS = 5 * 60_000;

export function PauseChoice({
  app,
  link,
  headline,
  facts,
  mini,
  face,
  quote,
  restPick,
  offers,
  task,
  late,
  waitSeconds,
  opened,
  turnedBack,
  chosenWatch = false,
}: {
  app: string;
  link: string | null;
  headline: string;
  facts: string[];
  mini: ReactNode;
  face: ReactNode;
  quote: ReactNode;
  restPick: string | null;
  /** Something to watch or read instead; empty after 9 PM. */
  offers: PickOffer[];
  task: PutOffTask | null;
  /** After 9 PM: bed, not a task. */
  late: boolean;
  waitSeconds: number;
  opened: number;
  turnedBack: number;
  chosenWatch?: boolean;
}) {
  const router = useRouter();
  const [left, setLeft] = useState(waitSeconds);
  /** Set once the app stays shut: the closing screen's line. */
  const [closed, setClosed] = useState<string | null>(null);
  /** "Open" was picked: this screen is out of date once he's back. */
  const [passed, setPassed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const hiddenAt = useRef<number | null>(null);

  // Being here means the app was left: end its session once.
  useEffect(() => {
    void leftAppForPauseAction(app);
  }, [app]);

  useEffect(() => {
    holdPause(!passed);
    return () => holdPause(false);
  }, [passed]);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  // Leaving starts the wait over, and an old question isn't asked again.
  useEffect(() => {
    let gone = false;
    const onChange = () => {
      if (document.hidden) {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current === null ? 0 : Date.now() - hiddenAt.current;
      hiddenAt.current = null;
      if (away <= STALE_MS) return setLeft(waitSeconds);
      // A new pause on its way must win: moving the page now would cancel it.
      void pauseOutcome().then((outcome) => {
        if (outcome === "none" && !gone && !document.hidden) router.replace("/app");
      });
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [router, waitSeconds]);

  const run = (work: () => Promise<void>) =>
    startTransition(async () => {
      setNote(null);
      try {
        await work();
      } catch {
        setNote("That didn't save. Try again.");
      }
    });

  const doTask = () =>
    run(async () => {
      if (!task) return;
      const result = await startPutOffTaskAction(app, task.id);
      if (!result.ok) return setNote(result.error);
      router.replace("/app");
    });

  const choosePick = (pick: PickOffer) =>
    run(async () => {
      const result = await choosePickInsteadAction(app, pick.id);
      if (!result.ok) return setNote(result.error);
      router.replace(`/app/picks/${encodeURIComponent(pick.id)}`);
    });

  const skip = () =>
    run(async () => {
      const tally = pauseTallyLine({ opened, turnedBack: turnedBack + 1 });
      const result = await answerPauseAction(app, "skip");
      if (!result.ok) return setNote(result.error);
      setClosed(`${tally}.`);
    });

  const open = (options: { minutes?: number; chosen?: boolean }) =>
    run(async () => {
      const result = await answerPauseAction(app, "open", options);
      if (!result.ok) return setNote(result.error);
      setPassed(true);
      if (link) window.location.href = link;
      else setNote(options.minutes ? `OK. ${app} opens for ${options.minutes} minutes.` : `OK. ${app} opens now.`);
    });

  if (closed) {
    return (
      <div className="flex flex-1 flex-col" data-testid="pause-closed">
        <div className="flex flex-1 flex-col items-center justify-center gap-6">
          <FaceRing progress={1} tone="done" label={`${app} stayed shut`}>
            {face}
          </FaceRing>
          <div role="status">
            <p className="text-[1.875rem] font-semibold leading-tight" style={{ color: "var(--text)" }}>
              {late ? "Good night" : `${app} stayed shut`}
            </p>
            <p className="mt-2 text-[0.9375rem]" style={{ color: "var(--text-muted)" }}>
              {closed} You can lock your phone now.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn-ghost w-full justify-center py-3"
          onClick={() => router.replace("/app")}
          data-testid="pause-today"
        >
          Go to Today
        </button>
      </div>
    );
  }

  const waiting = left > 0;
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center gap-5 pb-6">
        <FaceRing progress={waitSeconds > 0 ? (waitSeconds - left) / waitSeconds : 1} label={waiting ? `${left} seconds left` : "The wait is over"}>
          {face}
        </FaceRing>
        <div>
          <h1 className="text-[1.875rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }} data-testid="pause-fact">
            {headline}
          </h1>
          {facts.map((fact) => (
            <p key={fact} className="mt-1.5 text-[0.9375rem] tabular" style={{ color: "var(--text-muted)" }} data-testid="pause-detail">
              {fact}
            </p>
          ))}
          <p className="mt-1.5 min-h-5 text-[0.8125rem] tabular" style={{ color: "var(--text-faint)" }}>
            {mini}
          </p>
        </div>
        {quote}
      </div>

      <div className="space-y-2.5">
        {task ? (
          <div
            className="flex items-center gap-3 rounded-xl border py-3 pl-4 pr-3 text-left"
            style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
            data-testid="pause-task"
          >
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug" style={{ color: "var(--text)" }}>
                {task.title}
              </p>
              <p className="mt-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                {task.reason}
              </p>
            </div>
            <button
              type="button"
              className="btn-ghost shrink-0 justify-center border px-3"
              style={{ borderColor: "var(--border)" }}
              onClick={doTask}
              disabled={pending}
              data-testid="pause-do-task"
            >
              Do 5 min
            </button>
          </div>
        ) : restPick ? (
          <p className="pb-1 text-[0.875rem]" style={{ color: "var(--text-muted)" }} data-testid="pause-rest">
            Want rest instead? {restPick}.
          </p>
        ) : null}

        <PickOfferRow offers={offers} disabled={pending} onChoose={choosePick} />

        <button
          type="button"
          className="btn-ink h-auto w-full justify-center py-4 text-[1.125rem]"
          onClick={skip}
          disabled={pending}
          data-testid="pause-skip"
        >
          {late ? "Go to bed instead" : `Don't open ${app}`}
        </button>

        {chosenWatch ? (
          <button
            type="button"
            className="btn-ghost w-full justify-center py-2.5"
            onClick={() => open({ chosen: true })}
            disabled={pending}
            data-testid="pause-chosen"
          >
            I picked a video, open it
          </button>
        ) : null}

        <div className="flex min-h-12 items-center justify-center gap-1" data-testid="pause-open-row">
          {waiting ? (
            <p className="text-[0.8125rem] tabular" style={{ color: "var(--text-faint)" }} data-testid="pause-wait">
              You can open {app} in {left}s
            </p>
          ) : (
            <>
              <span className="mr-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                Open for
              </span>
              {PASS_CHOICES.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className="min-h-11 rounded-lg px-3 text-[0.875rem] underline underline-offset-4 tabular disabled:opacity-60"
                  style={{ color: "var(--text-muted)" }}
                  onClick={() => open({ minutes })}
                  disabled={pending}
                  data-testid={`pause-open-${minutes}`}
                >
                  {minutes} min
                </button>
              ))}
            </>
          )}
        </div>
        {note ? (
          <p className="text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}
