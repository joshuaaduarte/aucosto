"use client";

// Floating "now tracking" bar: label, live elapsed time, a note button, Stop,
// and a Switch link to the time page (where the one-tap switch panel lives).
// Hidden on /app/time itself — the running card there already shows all of
// this. Sits above the mobile tab bar; floats at the bottom on desktop.
//
// The note button opens a compact popover above the pill: type freely and it
// saves itself (1s debounce + on close/blur) without stopping the timer. Since
// this bar is always on screen, it's the highest-value place to capture a
// thought mid-task regardless of which page you're on.

import Link from "@/components/app-link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { formatDuration } from "@/lib/time";
import { NOT_SAVED, showToast } from "./app-toast";
import { keepTimerGoing, stopEntry, updateEntryNotes } from "../time/actions";
import {
  BackdatedStopModal,
  ClockRewindIcon,
} from "../time/backdated-stop-modal";
import { PipLaunchButton } from "../time/pip-launch-button";
import type { PipState } from "./pip-data";
import { NEXT_TIME_SHOW_MINUTES } from "@/lib/next-time";
import { askNextTime } from "./next-time-ask";
import { TIMER_CHANGED_EVENT } from "./native-bridge-events";

/** "Keep going" asks again after this long (planned/learned checks)… */
const PLAN_SNOOZE_MS = 30 * 60 * 1000;
/** …or this long, for the 4-hour forgotten-timer fallback. */
const FALLBACK_SNOOZE_MS = 2 * 60 * 60 * 1000;

export function TimerBarClient({
  entryId,
  entryLabel,
  color,
  startedAtIso,
  initialNotes,
  pipState,
  check,
  pickUp = null,
}: {
  entryId: string;
  entryLabel: string;
  color: string;
  startedAtIso: string;
  initialNotes: string | null;
  pipState: PipState;
  /** Last time's "next time, start with…" line for this project. */
  pickUp?: string | null;
  /**
   * When to ask "Still on …?": planned length + 15 min, a quarter past the
   * usual length once there's history, else 4 hours (src/lib/learned-durations.ts).
   */
  check: {
    checkAtIso: string;
    line: string;
    reason: "plan" | "history" | "fallback";
    /** "No answer by 12:30 PM and it will be set to end at 11:45 AM." */
    stopLine: string;
  };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const startedAt = new Date(startedAtIso).getTime();
  const [now, setNow] = useState(() => Date.now());

  const [noteOpen, setNoteOpen] = useState(false);
  const [pickUpClosed, setPickUpClosed] = useState(false);
  // Running-long guard: past the check time the bar asks "Still on …?".
  // "Keep going" snoozes it (30 minutes, or 2 hours for the 4-hour fallback).
  const [askAtMs, setAskAtMs] = useState(() => new Date(check.checkAtIso).getTime());
  const snoozeMs = check.reason === "fallback" ? FALLBACK_SNOOZE_MS : PLAN_SNOOZE_MS;
  const [stopAtOpen, setStopAtOpen] = useState(false);
  const [notes, setNotes] = useState(initialNotes ?? "");
  // notesRef mirrors the latest text so the document-level outside-click
  // listener (bound once per open) always flushes the current value, not the
  // value captured when the popover opened.
  const notesRef = useRef(initialNotes ?? "");
  const lastSaved = useRef(initialNotes ?? "");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Tell the iPhone app's bridge (native-bridge.tsx) the timer changed, so
  // the lock screen and widgets follow right away. A no-op in a browser.
  useEffect(() => {
    window.dispatchEvent(new Event(TIMER_CHANGED_EVENT));
    return () => {
      window.dispatchEvent(new Event(TIMER_CHANGED_EVENT));
    };
  }, [entryId]);

  // Note state is seeded once per entry: the parent keys this component by
  // entryId, so switching timers remounts the bar and nothing leaks between
  // entries.

  const save = (value: string) => {
    if (value === lastSaved.current) return;
    lastSaved.current = value;
    void updateEntryNotes(entryId, value);
  };

  const handleChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value;
    setNotes(value);
    notesRef.current = value;
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => save(value), 800);
  };

  const flush = () => {
    if (debounce.current) clearTimeout(debounce.current);
    save(notesRef.current);
  };

  // Dismiss on outside click (flushing whatever's typed first).
  useEffect(() => {
    if (!noteOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        if (debounce.current) clearTimeout(debounce.current);
        save(notesRef.current);
        setNoteOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
    // Reads happen through refs; save closes over only stable values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteOpen]);

  if (pathname === "/app/time") return null;

  const hasNote = notes.trim().length > 0;
  const elapsedMs = now - startedAt;
  const askStillOn = now >= askAtMs && !stopAtOpen;

  return (
    <>
      {/* Publish reserved height while visible: FABs and page content read
          --timer-bar-height to shift above the bar (0 when no timer). */}
      {/* Phones: a strip docked on top of the tab bar, like a music app's
          mini-player. Desktop: a floating pill. */}
      <style>{`:root{--timer-bar-height:2.75rem}@media (min-width:1024px){:root{--timer-bar-height:3.25rem}}`}</style>
      <div
        className="pointer-events-none fixed inset-x-0 flex justify-center px-0 lg:px-4 lg:pb-2"
        style={{
          zIndex: 41,
          bottom: "calc(var(--mobile-tabbar-height, 0px) + var(--safe-area-bottom, 0px))",
        }}
      >
      <div ref={wrapperRef} className="pointer-events-auto relative w-full lg:max-w-[26rem]">
        {askStillOn && !noteOpen ? (
          <div
            role="alertdialog"
            aria-label="Is this timer still running?"
            className="absolute inset-x-2 bottom-full mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 lg:inset-x-0"
            style={{
              background: "var(--bg-page)",
              borderColor: "var(--border-soft)",
              boxShadow: "var(--shadow-pop)",
            }}
          >
            <p className="min-w-0 text-[0.8125rem]" style={{ color: "var(--text)" }}>
              Still on <strong>{entryLabel}</strong>? It&apos;s been {formatDuration(elapsedMs)}.
              {check.line ? ` ${check.line}` : ""}
              {check.stopLine ? (
                <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                  {check.stopLine}
                </span>
              ) : null}
            </p>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                onClick={() => {
                  setAskAtMs(now + snoozeMs);
                  // Recorded so the automatic stop waits too.
                  void keepTimerGoing(entryId, Math.round(snoozeMs / 60_000));
                }}
              >
                Keep going
              </button>
              <button
                type="button"
                className="btn-ink h-8 px-3 text-[0.75rem]"
                onClick={() => {
                  flush();
                  setStopAtOpen(true);
                }}
              >
                Stop at…
              </button>
            </div>
          </div>
        ) : null}

        {pickUp && !pickUpClosed && !noteOpen && !askStillOn && elapsedMs < NEXT_TIME_SHOW_MINUTES * 60_000 ? (
          <div
            role="note"
            className="absolute inset-x-2 bottom-full mb-2 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 lg:inset-x-0"
            style={{
              background: "var(--bg-page)",
              borderColor: "var(--border-soft)",
              boxShadow: "var(--shadow-pop)",
            }}
            data-testid="timer-pick-up"
          >
            <p className="min-w-0 text-[0.8125rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
              You said to start with: {pickUp}
            </p>
            <button
              type="button"
              className="btn-ghost shrink-0"
              onClick={() => setPickUpClosed(true)}
            >
              Close
            </button>
          </div>
        ) : null}

        {/* Note popover, anchored above the pill. */}
        {noteOpen ? (
          <div
            className="absolute inset-x-2 bottom-full mb-2 rounded-2xl border p-2 shadow-lg lg:inset-x-0"
            style={{
              background: "var(--bg-page)",
              borderColor: "var(--border-soft)",
              boxShadow: "var(--shadow-pop)",
            }}
          >
            <textarea
              rows={2}
              value={notes}
              onChange={handleChange}
              onBlur={flush}
              placeholder="Add a note…"
              aria-label="Notes for the running session"
              className="field w-full resize-none"
              autoFocus
            />
          </div>
        ) : null}

        <div
          className="timer-strip flex items-center gap-2.5 border-t py-1.5 pl-4 pr-2 lg:rounded-full lg:border lg:pl-3.5 lg:pr-1.5"
          style={{
            borderColor: "var(--border-soft)",
          }}
        >
          <span
            className="ink-pulse h-2 w-2 shrink-0 rounded-full"
            style={{ background: color }}
            aria-hidden
          />
          <Link
            href="/app/time"
            className="min-w-0 truncate text-[0.8125rem] font-medium"
            style={{ color: "var(--text)" }}
          >
            {entryLabel}
          </Link>
          <span
            className="tabular ml-auto shrink-0 text-[0.8125rem] font-semibold"
            style={{ color: "var(--text)", fontFeatureSettings: '"tnum" 1' }}
            // The clock moves on between the server's render and the browser's.
            suppressHydrationWarning
          >
            {formatDuration(now - startedAt)}
          </span>
          <button
            type="button"
            onClick={() => {
              if (noteOpen) flush();
              setNoteOpen((open) => !open);
            }}
            aria-label={hasNote ? "Edit session note" : "Add a session note"}
            aria-pressed={noteOpen}
            className="btn-icon h-8 w-8 shrink-0 rounded-full text-[0.875rem]"
            style={{
              background: noteOpen || hasNote ? "var(--bg-tint)" : "transparent",
              color: hasNote ? "var(--text)" : "var(--text-muted)",
            }}
          >
            <span aria-hidden>📝</span>
          </button>
          {/* Pop the timer into a floating always-on-top window. Desktop only
              (Document PiP is a desktop-Chrome feature) and self-hides where
              unsupported. */}
          <PipLaunchButton
            state={pipState}
            iconOnly
            className="btn-icon hidden h-8 w-8 shrink-0 items-center justify-center rounded-full md:inline-flex"
          />
          <Link
            href="/app/time"
            className="btn-ghost h-8 shrink-0 rounded-full px-2.5 text-[0.75rem]"
          >
            Switch
          </Link>
          {/* Secondary stop: end the entry at an earlier time. Kept as a small
              icon so the primary "Stop now" stays the fast, obvious action. */}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              flush();
              setStopAtOpen(true);
            }}
            aria-label="Stop at an earlier time"
            className="btn-icon h-8 w-8 shrink-0 rounded-full"
            style={{ color: "var(--text-muted)" }}
          >
            <ClockRewindIcon />
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                flush();
                try {
                  const project = await stopEntry();
                  askNextTime(project, `Stopped ${entryLabel} after ${formatDuration(now - startedAt)}`);
                  router.refresh();
                } catch {
                  showToast({ message: NOT_SAVED });
                }
              })
            }
            className="btn-ink h-8 shrink-0 rounded-full px-3 text-[0.75rem]"
          >
            {pending ? "..." : "Stop"}
          </button>
        </div>
      </div>
      </div>

      {stopAtOpen ? (
        <BackdatedStopModal
          startedAtIso={startedAtIso}
          onClose={() => setStopAtOpen(false)}
          onStopped={() => {
            setStopAtOpen(false);
            // Off the time page here — send Josh to it so the gap-backfill card
            // for the freshly opened gap is right in front of him.
            router.push("/app/time");
          }}
        />
      ) : null}
    </>
  );
}
