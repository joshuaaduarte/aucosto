// Keeps the iPhone app's timer surfaces in step with the running timer,
// wherever it was started or stopped (the web app, Claude, the PiP window,
// a widget button): the lock-screen Live Activity is started, updated or
// ended by push, and the app is asked to refresh its widgets.
//
// The time service calls scheduleTimerSurfaceSync after every timer change.
// The sync runs after the response (next/server `after`) so links made right
// after a start (calendar block, project tag) are already in place, and a
// burst of changes in one request syncs once.

import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRunningEntry } from "@/lib/services/time";
import {
  clearLiveActivity,
  listNativePushTargets,
  sendLiveActivityPush,
  sendNativeRefresh,
} from "@/lib/services/devices";
import { liveActivityWorthy, timerContentState, type TimerContentState } from "@/lib/native-timer";

/** Must match the Swift type name ActivityKit decodes push-to-start into. */
export const TIMER_ACTIVITY_TYPE = "TimerActivityAttributes";

const pending = new Set<string>();

/** Queue a sync for after this request. Safe to call from anywhere; never throws. */
export function scheduleTimerSurfaceSync(userId: string): void {
  if (process.env.VITEST) return;
  if (pending.has(userId)) return;
  pending.add(userId);
  const run = async () => {
    pending.delete(userId);
    await syncTimerSurfaces(userId).catch((error) => {
      console.error("[timer-surfaces] sync failed", error);
    });
  };
  try {
    after(run);
  } catch {
    // Outside a request (scripts, crons that call services directly).
    void run();
  }
}

/** The Live Activity content for the user's running timer, or null. */
export async function currentTimerState(userId: string, now: Date = new Date()): Promise<TimerContentState | null> {
  // Loaded lazily: the time service imports this module, and these pull in
  // auth + every tool's service.
  const [{ getViewerContextForUser }, { loadDeviceToday }] = await Promise.all([
    import("@/lib/viewer-context"),
    import("@/lib/device-today"),
  ]);
  const viewer = await getViewerContextForUser(userId);
  if (!viewer || viewer.role !== "owner") return null;
  const today = await loadDeviceToday(viewer, now);
  if (!today.running) return null;
  return timerContentState({
    entryId: today.running.entryId,
    label: today.running.label,
    colorHex: today.running.colorHex,
    startedAt: new Date(today.running.startedAt * 1000),
    targetEnd: today.running.targetEnd ? new Date(today.running.targetEnd * 1000) : null,
    nextLabel: today.nextBlock?.title ?? null,
    running: true,
  });
}

/** Remember which entry a phone was last asked to start, so it isn't asked twice. */
async function markStartSent(rowId: string, entryId: string): Promise<void> {
  await prisma.pushSubscription
    .update({ where: { id: rowId }, data: { userAgent: entryId } })
    .catch(() => {});
}

export async function syncTimerSurfaces(userId: string, now: Date = new Date()): Promise<void> {
  const targets = await listNativePushTargets(userId);
  const hasAny =
    targets.apns.length + targets.liveActivityStart.length + targets.liveActivities.length > 0;
  if (!hasAny) return;

  const running = await getRunningEntry(userId);
  const state = running && liveActivityWorthy(running.startedAt, now) ? await currentTimerState(userId, now) : null;

  // Activities already on a phone: update the one showing this timer, end the rest.
  for (const activity of targets.liveActivities) {
    if (state && activity.entryId === state.entryId) {
      await sendLiveActivityPush(activity, {
        event: "update",
        contentState: state,
        staleDate: state.targetEnd ? new Date(state.targetEnd * 1000) : null,
      });
    } else {
      await sendLiveActivityPush(activity, {
        event: "end",
        contentState: emptyState(activity.entryId),
        dismissalDate: now,
      });
      await clearLiveActivity(userId, activity.deviceId).catch(() => {});
    }
  }

  // Phones not showing this timer yet: start it by push.
  if (state) {
    const showing = new Set(
      targets.liveActivities
        .filter((activity) => activity.entryId === state.entryId)
        .map((activity) => activity.deviceId),
    );
    const startRows = await prisma.pushSubscription.findMany({
      where: { id: { in: targets.liveActivityStart.map((target) => target.id) } },
      select: { id: true, userAgent: true },
    });
    const lastStarted = new Map(startRows.map((row) => [row.id, row.userAgent]));
    for (const target of targets.liveActivityStart) {
      if (showing.has(target.deviceId)) continue;
      if (lastStarted.get(target.id) === state.entryId) continue;
      const ok = await sendLiveActivityPush(target, {
        event: "start",
        attributesType: TIMER_ACTIVITY_TYPE,
        attributes: { kind: "timer" },
        contentState: state,
        staleDate: state.targetEnd ? new Date(state.targetEnd * 1000) : null,
        alert: { title: state.label, body: "Timer started" },
      });
      if (ok) await markStartSent(target.id, state.entryId);
    }
  }

  // Widgets show the timer too: wake the app to reload them.
  await sendNativeRefresh(userId, "timer");
}

function emptyState(entryId: string | null): TimerContentState {
  return {
    entryId: entryId ?? "",
    label: "Timer stopped",
    colorHex: "#6366f1",
    startedAt: Math.floor(Date.now() / 1000),
    targetEnd: null,
    nextLabel: null,
    running: false,
  };
}
