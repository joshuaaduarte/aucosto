// "Running long" push: one notification per timer once it passes its check
// time (planned length + 15 min, or a quarter past the usual length — see
// src/lib/learned-durations.ts). A cross-tool orchestrator: composes the
// time, time-durations and events services only, never prisma.
//
// Called by /api/cron/timer-check, which runs every few minutes when an
// outside scheduler is set up (see .github/workflows/timer-check.yml), and
// by the regular nudge crons as a backstop.

import "server-only";
import { overrunPushCopy } from "@/lib/learned-durations";
import { listPartnerUserIds } from "@/lib/household";
import { findLatestEvent, recordEvent } from "@/lib/services/events";
import {
  listSubscribedUserIds,
  sendPushToUser,
  type PushPayload,
} from "@/lib/services/push";
import { getRunningEntry } from "@/lib/services/time";
import { getRunningTimerCheck } from "@/lib/services/time-durations";
import { shouldAskAboutTimer } from "@/lib/native-timer";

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
    return {
      entryId: running.id,
      reason: check.reason,
      payload: {
        ...overrunPushCopy({ label: running.label, elapsedMinutes, check }),
        category: TIMER_OVERRUN_CATEGORY,
        data: { entryId: running.id },
      },
    };
  } catch (error) {
    console.error("[timer-overrun] resolve failed", { userId }, error);
    return null;
  }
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

/** Check every subscribed owner's running timer. Used by both cron routes. */
export async function runTimerChecks(now: Date): Promise<{ checked: number; sent: number }> {
  const subscribed = await listSubscribedUserIds();
  // Partners only see Money and Home; timers are the owner's.
  const partners = new Set(await listPartnerUserIds());
  const userIds = subscribed.filter((id) => !partners.has(id));
  let sent = 0;
  for (const userId of userIds) {
    try {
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
  return { checked: userIds.length, sent };
}
