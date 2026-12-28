// Global running-timer bar (server half).
// Rendered from the app layout on every page so a live timer is always
// visible and stoppable without navigating to /app/time. Server actions
// refresh the layout tree, so starting/stopping anywhere updates the bar.

import { getRunningEntry } from "@/lib/services/time";
import { categoryColor } from "@/lib/time-categories";
import { TimerBarClient } from "./timer-bar-client";
import { loadPipState } from "./pip-data";
import { getRunningTimerCheck } from "@/lib/services/time-durations";
import { timerCheckLine } from "@/lib/learned-durations";
import { findLatestEvent } from "@/lib/services/events";
import { autoStopAt, autoStopLine, guessedEnd } from "@/lib/timer-autostop";
import { noteForTimer } from "@/lib/next-time";
import { listNextTimeNotes } from "@/lib/services/next-time";
import { OVERRUN_SNOOZED_EVENT } from "@/lib/timer-overrun";

export async function RunningTimerBar({ userId }: { userId: string }) {
  const running = await getRunningEntry(userId);
  if (!running) return null;

  // Full PiP mini-app snapshot (only fetched when a timer is actually
  // running, so idle pages pay nothing); when to ask "still on this?" (never
  // throws, falls back to 4 hours); and whether a "Keep going" pushed the
  // self-stop back (unanswered, it stops itself an hour later, see
  // src/lib/timer-autostop.ts; cosmetic: a failed read just drops it).
  // Independent reads, fetched together.
  const [pipState, check, snoozed, nextTime] = await Promise.all([
    loadPipState(userId),
    getRunningTimerCheck(userId, running),
    findLatestEvent(userId, OVERRUN_SNOOZED_EVENT, running.id).catch(() => null),
    running.projectId ? listNextTimeNotes(userId) : null,
  ]);
  const until = (snoozed?.meta as { until?: string } | null)?.until;
  const snoozeUntil = until ? new Date(until) : null;
  const stopAt = autoStopAt(check, snoozeUntil && !Number.isNaN(snoozeUntil.getTime()) ? snoozeUntil : null);
  const stopLine = autoStopLine({
    stopAt,
    endAt: guessedEnd({ check, startedAt: running.startedAt, plannedEndsAt: check.plannedEndsAt, now: stopAt }),
  });

  // Keyed by entry id so switching timers remounts the bar — note state and
  // the popover are seeded from props once per entry and can't leak across.
  return (
    <TimerBarClient
      key={running.id}
      entryId={running.id}
      entryLabel={running.label}
      color={categoryColor(running.category)}
      startedAtIso={running.startedAt.toISOString()}
      initialNotes={running.notes}
      pipState={pipState}
      pickUp={noteForTimer(nextTime?.get(running.projectId ?? ""), running.startedAt)}
      check={{
        checkAtIso: check.checkAt.toISOString(),
        line: timerCheckLine(check),
        reason: check.reason,
        stopLine,
      }}
    />
  );
}
