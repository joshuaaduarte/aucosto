"use client";

// The focus block under way on Mini Josh's page: 25 clean minutes, ticking
// here from when it began, shown as a drone he puts together. When a block
// is done the page refreshes, so a present that it opened shows up at once.
// Rules: src/lib/mini-me-focus.ts.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { BLOCK_MINUTES, type FocusView } from "@/lib/mini-me-focus";
import { MAX_BLOCKS_A_DAY } from "@/lib/mini-me-earning";
import { SectionLabel } from "@/components/ui";
import { miniMeFixAction } from "../actions";

function useMinutesSince(startMs: number | null): number {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (startMs === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [startMs]);
  if (startMs === null || now === null) return 0;
  return Math.max(0, (now - startMs) / 60_000);
}

/** Inside the "Right now" card: the block under way while a focus timer runs, or a way to start one. */
export function FocusProject({ focus, blocksToday, showStart = true }: { focus: FocusView; blocksToday: number; showStart?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const minutes = useMinutesSince(focus.buildStartMs);
  const whole = Math.floor(minutes / BLOCK_MINUTES);
  const into = minutes - whole * BLOCK_MINUTES;
  const pct = Math.round((into / BLOCK_MINUTES) * 100);

  // A block finished while you watched: fetch what it opened, once per block.
  const seen = useRef(0);
  useEffect(() => {
    if (whole > seen.current) router.refresh();
    seen.current = whole;
  }, [whole, router]);

  const start = () => {
    setNote(null);
    startTransition(async () => {
      const result = await miniMeFixAction("start_focus");
      setNote(result.ok ? result.note : result.error);
      if (result.ok) router.refresh();
    });
  };

  const full = blocksToday >= MAX_BLOCKS_A_DAY;
  const line = { color: "var(--text)" };
  return (
    <div className="space-y-2.5 border-t pt-3" style={{ borderColor: "var(--border-soft)" }} data-testid="focus-project">
      <div className="flex items-baseline justify-between gap-3">
        <SectionLabel as="h3">Focus block</SectionLabel>
        <span className="text-[0.75rem] tabular-nums" style={{ color: "var(--text-faint)" }} data-testid="focus-today">
          {Math.min(blocksToday, MAX_BLOCKS_A_DAY)} today
        </span>
      </div>

      {full ? (
        <p className="text-[0.875rem]" style={line}>
          {MAX_BLOCKS_A_DAY} clean blocks today, which is as many as count. He&apos;s proud of you. Go rest.
        </p>
      ) : focus.building ? (
        <div className="space-y-1.5" data-testid="focus-building">
          <p className="text-[0.875rem]" style={line}>
            Putting a drone together
            {focus.timerLabel ? ` while you do ${focus.timerLabel}` : ""}.
          </p>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
            <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: "#5D9A6B" }} />
          </div>
          <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {Math.floor(into)} of {BLOCK_MINUTES} min. Stay off your watched apps and it counts.
          </p>
        </div>
      ) : focus.distracted ? (
        <p className="text-[0.875rem]" style={line} data-testid="focus-dropped">
          He dropped this block when {focus.lastDrop?.app ?? "a watched app"} opened. Close it and a new one starts. Everything before it still counts.
        </p>
      ) : focus.tooLate ? (
        <p className="text-[0.875rem]" style={line} data-testid="focus-late">
          It&apos;s past 9:30 PM, so this one doesn&apos;t count toward his place. Sleep does.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-[0.875rem]" style={line}>
            Start a timer and stay off your watched apps. Every clean {BLOCK_MINUTES} minutes counts toward his place.
          </p>
          {showStart ? (
            <button type="button" className="btn-ghost text-[0.8125rem]" disabled={pending} onClick={start} data-testid="focus-start">
              Start a focus timer
            </button>
          ) : null}
        </div>
      )}

      {note ? (
        <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }} role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
