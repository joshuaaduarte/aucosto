// "Running long" push: one notification per timer once it passes its check
// time (planned length + 15 min, or a quarter past the usual length — see
// src/lib/learned-durations.ts). A cross-tool orchestrator: composes the
// time, time-durations and events services only, never prisma.
//
// Called by /api/cron/timer-check, which Vercel runs every 15 minutes (the
// `timer-check` schedule in vercel.json), and by the regular nudge crons as
// a backstop.
//
// The push alone never caught much: the iPhone build has no push and web push
// needs the home-screen app, so day-long work timers kept running. Now every
// user with a running timer is checked, push or not, and a timer an hour past
// its check time with no answer is stopped at the best guess of its real end
// (rules: src/lib/timer-autostop.ts), listed on Today with Undo.

import "server-only";
import { overrunPushCopy } from "@/lib/learned-durations";
import { listPartnerUserIds } from "@/lib/household";
import { findLatestEvent, recordEvent } from "@/lib/services/events";
import {
  listSubscribedUserIds,
  sendPushToUser,
  type PushPayload,
} from "@/lib/services/push";
import { getRunningEntry, listUserIdsWithRunningTimers, stopRunning, updateEntry } from "@/lib/services/time";
import { getRunningTimerCheck } from "@/lib/services/time-durations";
import { shouldAskAboutTimer } from "@/lib/native-timer";
import {
  autoStopAt,
  autoStopDecision,
  autoStopLine,
  autoStopNotes,
  autoStopPushCopy,
  guessedEnd,
  TIMER_AUTO_STOPPED_EVENT,
} from "@/lib/timer-autostop";

export const OVERRUN_NOTIFIED_EVENT = "time.overrun_notified";
/** "15 more minutes" from the iPhone notification (src/lib/device-actions.ts). */
export const OVERRUN_SNOOZED_EVENT = "time.overrun_snoozed";
/** iPhone notification category: buttons Done / 15 more / Open. */
export const TIMER_OVERRUN_CATEGORY = "TIMER_OVERRUN";



/** The push to send for this user's running timer, or null. Never throws. */
export async function resolveTimerOverrunPush(
  userId: string,
  now: Date,
): Promise<{ entryId: string; reason: string; payload: PushPayload } | null> {
  try {
    const running = await getRunningEntry(userId);
    if (!running) return null;
    const check = await getRunningTimerCheck(userId, running, now);
    if (!check.overdue) return null;
    const [notified, snoozed] = await Promise.all([
      findLatestEvent(userId, OVERRUN_NOTIFIED_EVENT, running.id),
      findLatestEvent(userId, OVERRUN_SNOOZED_EVENT, running.id),
    ]);
    const until = (snoozed?.meta as { until?: string } | null)?.until;
    const ask = shouldAskAboutTimer({
      notifiedAt: notified?.at ?? null,
      snoozedAt: snoozed?.at ?? null,
      snoozeUntil: until ? new Date(until) : null,
      now,
    });
    if (!ask) return null;
    const elapsedMinutes = Math.round((now.getTime() - running.startedAt.getTime()) / 60_000);
    const copy = overrunPushCopy({ label: running.label, elapsedMinutes, check });
    const stopLine = autoStopLine({
      stopAt: autoStopAt(check, until ? new Date(until) : null),
      endAt: guessedEnd({ check, startedAt: running.startedAt, plannedEndsAt: check.plannedEndsAt, now }),
    });
    return {
      entryId: running.id,
      reason: check.reason,
      payload: {
        ...copy,
        body: `${copy.body} ${stopLine}`,
        category: TIMER_OVERRUN_CATEGORY,
        data: { entryId: running.id },
      },
    };
  } catch (error) {
    console.error("[timer-overrun] resolve failed", { userId }, error);
    return null;
  }
}

/**
 * "Keep going" on the timer bar: recorded like the iPhone's "15 more", so the
 * push and the automatic stop both wait. Only for the user's own running
 * timer. Returns false when that timer isn't running.
 */
export async function recordKeepGoing(
  userId: string,
  entryId: string,
  minutes: number,
  now: Date = new Date(),
): Promise<boolean> {
  const running = await getRunningEntry(userId);
  if (!running || running.id !== entryId) return false;
  const clamped = Math.min(240, Math.max(5, Math.round(minutes)));
  await recordEvent({
    userId,
    tool: "time",
    type: OVERRUN_SNOOZED_EVENT,
    refId: entryId,
    meta: { minutes: clamped, until: new Date(now.getTime() + clamped * 60_000).toISOString(), via: "timer_bar" },
  });
  return true;
}

/** Remember the push went out, so each timer is asked about once. */
export async function markTimerOverrunNotified(
  userId: string,
  entryId: string,
  reason: string,
): Promise<void> {
  await recordEvent({
    userId,
    tool: "time",
    type: OVERRUN_NOTIFIED_EVENT,
    refId: entryId,
    meta: { reason },
  });
}

/**
 * Stop the running timer if it is an hour past its check time (or past a
 * "Keep going") with no answer. Returns what was stopped, or null. Never
 * throws.
 */
export async function autoStopForgottenTimer(
  userId: string,
  now: Date,
): Promise<{ entryId: string; label: string; endAt: Date } | null> {
  try {
    const running = await getRunningEntry(userId);
    if (!running) return null;
    const check = await getRunningTimerCheck(userId, running, now);
    if (!check.overdue) return null;
    const snoozed = await findLatestEvent(userId, OVERRUN_SNOOZED_EVENT, running.id);
    const until = (snoozed?.meta as { until?: string } | null)?.until;
    const snoozeUntil = until ? new Date(until) : null;
    const decision = autoStopDecision({
      check,
      startedAt: running.startedAt,
      plannedEndsAt: check.plannedEndsAt,
      snoozeUntil: snoozeUntil && !Number.isNaN(snoozeUntil.getTime()) ? snoozeUntil : null,
      now,
    });
    if (!decision.stop) return null;
    // Re-read right before stopping: a stop or switch since then wins.
    const still = await getRunningEntry(userId);
    if (!still || still.id !== running.id) return null;
    await stopRunning(userId, decision.endAt);
    await updateEntry(userId, running.id, { notes: autoStopNotes(running.notes) });
    await recordEvent({
      userId,
      tool: "time",
      type: TIMER_AUTO_STOPPED_EVENT,
      refId: running.id,
      meta: {
        label: running.label,
        at: decision.endAt.toISOString(),
        reason: check.reason,
        notesBefore: running.notes ?? null,
        ranMinutes: Math.round((now.getTime() - running.startedAt.getTime()) / 60_000),
      },
    });
    return { entryId: running.id, label: running.label, endAt: decision.endAt };
  } catch (error) {
    console.error("[timer-overrun] auto-stop failed", { userId }, error);
    return null;
  }
}

/**
 * Check every owner's running timer: stop forgotten ones, ask about the rest
 * by push where a device is subscribed. Used by both cron routes.
 */
export async function runTimerChecks(
  now: Date,
): Promise<{ checked: number; sent: number; stopped: number }> {
  const [subscribed, running, partnerIds] = await Promise.all([
    listSubscribedUserIds(),
    listUserIdsWithRunningTimers().catch((error) => {
      console.error("[timer-overrun] running list failed", error);
      return [] as string[];
    }),
    listPartnerUserIds(),
  ]);
  // Partners only see Money and Home; timers are the owner's.
  const partners = new Set(partnerIds);
  const canPush = new Set(subscribed);
  const userIds = running.filter((id) => !partners.has(id));
  let sent = 0;
  let stopped = 0;
  for (const userId of userIds) {
    try {
      const stop = await autoStopForgottenTimer(userId, now);
      if (stop) {
        stopped += 1;
        if (canPush.has(userId)) {
          await sendPushToUser(userId, autoStopPushCopy({ label: stop.label, endAt: stop.endAt }));
        }
        continue;
      }
      if (!canPush.has(userId)) continue;
      const overrun = await resolveTimerOverrunPush(userId, now);
      if (!overrun) continue;
      const delivered = await sendPushToUser(userId, overrun.payload);
      if (delivered > 0) {
        await markTimerOverrunNotified(userId, overrun.entryId, overrun.reason);
        sent += delivered;
      }
    } catch (error) {
      console.error("[timer-overrun] check failed", { userId }, error);
    }
  }
  return { checked: userIds.length, sent, stopped };
}
