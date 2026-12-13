"use client";

// Breathe for five seconds, then pick. "Don't open" goes to Today; "Open
// anyway" records a 15-minute pass (so the automation doesn't bounce back
// here) and hands over to the app.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerPauseAction } from "../_components/phone-nudge-actions";
import { PAUSE_PASS_MINUTES } from "@/lib/phone-nudges";

const WAIT_SECONDS = 5;

export function PauseChoice({ app, link }: { app: string; link: string | null }) {
  const router = useRouter();
  const [left, setLeft] = useState(WAIT_SECONDS);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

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

  const waiting = left > 0;
  return (
    <div className="space-y-3">
      <div
        aria-hidden
        className="mx-auto h-1.5 w-40 overflow-hidden rounded-full"
        style={{ background: "var(--border-faint)" }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-1000 ease-linear"
          style={{ width: `${((WAIT_SECONDS - left) / WAIT_SECONDS) * 100}%`, background: "var(--accent-strong)" }}
        />
      </div>
      <button
        type="button"
        className="btn-ink w-full justify-center py-3 text-[1rem]"
        onClick={skip}
        disabled={pending}
        data-testid="pause-skip"
      >
        Don&apos;t open {app}
      </button>
      <button
        type="button"
        className="btn-ghost w-full justify-center text-[0.875rem]"
        onClick={open}
        disabled={waiting || pending}
        data-testid="pause-open"
      >
        {waiting ? `Open anyway in ${left}…` : `Open ${app} anyway`}
      </button>
      {note ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
