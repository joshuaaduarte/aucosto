// The app lock's reads and writes ("Earn it", "Focus lock"). The rules are
// pure, in src/lib/app-lock.ts. No table: picks and emergency unlocks are
// events, on/off is part of phone.watch_set (services/phone.ts).
//   phone.lock_tasks_set   refId = day key, meta { day, taskIds } (newest per day wins)
//   phone.lock_tasks_auto  same shape: the top of the Today list, kept for the
//                          day so closing one doesn't pull the next one in.
//                          A pick for the same day always wins.
//   phone.lock_emergency   meta { app, reason }

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  LOW_DAY_SLEEP_MINUTES,
  appLockState,
  autoLockTaskIds,
  isFocusTimer,
  lockTaskIdsFromMeta,
  type AppLockState,
  type AppLockStatus,
  type LockFocus,
  type LockTask,
} from "@/lib/app-lock";
import { PHONE_DAY_START_HOUR, normalizeAppName, phoneDayStart, type AppUseSession } from "@/lib/app-usage";
import { localDayKey } from "@/lib/do-dates";
import { includesApp, type PhoneWatchSettings } from "@/lib/phone-nudges";
import { getDoItemText, listCompletedDoItemsSince, listDoItemTexts, listDoItems } from "@/lib/services/do";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { getTodayWakeStatus } from "@/lib/services/rhythms";
import { listRestDays } from "@/lib/services/streaks";
import { getRunningEntry } from "@/lib/services/time";
import { getWorkContextForDoItems, getWorkspaceNamesByProjectId } from "@/lib/services/work";
import { loadWorkTaskTest } from "@/lib/services/work-hours";

export const PHONE_LOCK_TASKS_SET_EVENT = "phone.lock_tasks_set";
export const PHONE_LOCK_TASKS_AUTO_EVENT = "phone.lock_tasks_auto";
export const PHONE_LOCK_EMERGENCY_EVENT = "phone.lock_emergency";

/** The tasks picked for a day, in order. Deleted ones are gone from the list. */
export async function getLockTasks(userId: string, dayKey: string): Promise<LockTask[]> {
  requireCan(userId, "phone", "read");
  const event = await findLatestEvent(userId, PHONE_LOCK_TASKS_SET_EVENT, dayKey);
  return readLockTasks(userId, lockTaskIdsFromMeta(event?.meta));
}

async function readLockTasks(userId: string, ids: string[]): Promise<LockTask[]> {
  const rows = await listDoItemTexts(userId, ids);
  return rows.map((row) => ({ id: row.id, title: row.title, done: row.status === "done", doneAt: row.completedAt }));
}

/**
 * Today's tasks when none were picked: the top of the Today list, chosen once
 * and kept until 4 AM. Empty on a rest day and while Today has nothing on it.
 */
async function getAutoLockTasks(userId: string, now: Date): Promise<LockTask[]> {
  const dayKey = localDayKey(phoneDayStart(now));
  const [event, restDays] = await Promise.all([
    findLatestEvent(userId, PHONE_LOCK_TASKS_AUTO_EVENT, dayKey),
    listRestDays(userId, now),
  ]);
  if (restDays.has(dayKey)) return [];
  if (event) return readLockTasks(userId, lockTaskIdsFromMeta(event.meta));
  // Past midnight is still last night: keep its tasks, never choose new ones.
  if (now.getHours() < PHONE_DAY_START_HOUR) return [];
  const [items, isWork] = await Promise.all([listDoItems(userId), loadWorkTaskTest(userId)]);
  const taskIds = autoLockTaskIds(items, dayKey, isWork);
  if (taskIds.length === 0) return [];
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_LOCK_TASKS_AUTO_EVENT,
    refId: dayKey,
    meta: { day: dayKey, taskIds },
  });
  return readLockTasks(userId, taskIds);
}

/** Today's tasks: the ones picked, else the top of the Today list. */
async function getTodayLockTasks(userId: string, now: Date): Promise<{ tasks: LockTask[]; auto: boolean }> {
  const picked = await getLockTasks(userId, localDayKey(phoneDayStart(now)));
  if (picked.length > 0) return { tasks: picked, auto: false };
  return { tasks: await getAutoLockTasks(userId, now), auto: true };
}

/** Pick a day's tasks (1 to 3). Throws when one isn't the person's. */
export async function setLockTasks(userId: string, dayKey: string, taskIds: string[]): Promise<void> {
  requireCan(userId, "phone", "write");
  const ids = lockTaskIdsFromMeta({ taskIds });
  if (ids.length === 0) throw new Error("Pick at least one task.");
  const rows = await Promise.all(ids.map((id) => getDoItemText(userId, id)));
  if (rows.some((row) => row === null)) throw new Error("One of those tasks is gone.");
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_LOCK_TASKS_SET_EVENT,
    refId: dayKey,
    meta: { day: dayKey, taskIds: ids },
  });
}

export async function recordEmergencyUnlock(userId: string, app: string, reason: AppLockStatus): Promise<void> {
  requireCan(userId, "phone", "write");
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_LOCK_EMERGENCY_EVENT,
    meta: { app: normalizeAppName(app), reason },
  });
}

/** The running timer when it counts as focus (Dash or work), else null. */
async function runningFocus(userId: string): Promise<LockFocus | null> {
  const entry = await getRunningEntry(userId);
  if (!entry) return null;
  const timer = { label: entry.label, category: entry.category, taskTitle: entry.doItem?.title ?? null };
  const focus = { label: entry.label, startedAt: entry.startedAt };
  if (isFocusTimer(timer)) return focus;
  if (!entry.doItemId && !entry.projectId) return null;
  const [workTasks, workProjects] = await Promise.all([
    getWorkContextForDoItems(userId),
    getWorkspaceNamesByProjectId(userId),
  ]);
  const isWork =
    (entry.doItemId ? workTasks.has(entry.doItemId) : false) ||
    (entry.projectId ? workProjects.has(entry.projectId) : false);
  return isFocusTimer({ ...timer, isWork }) ? focus : null;
}

const OFF = { enabled: false, tasks: [], doneToday: [], lowDay: false, focus: null, emergencies: [], sessions: [] };

/**
 * Where the lock stands. Never throws: a failed read turns it off for that
 * open, so a bug here can't lock anyone out of an app.
 */
export async function loadAppLock(
  userId: string,
  input: { app: string; settings: PhoneWatchSettings; sessions: AppUseSession[]; now: Date },
): Promise<AppLockState> {
  requireCan(userId, "phone", "read");
  const { app, now } = input;
  const todayStart = phoneDayStart(now);
  if (!includesApp(input.settings.lock, app)) return appLockState({ ...OFF, now, todayStart });
  try {
    const [{ tasks, auto }, done, wake, focus, emergencies] = await Promise.all([
      getTodayLockTasks(userId, now),
      listCompletedDoItemsSince(userId, todayStart),
      getTodayWakeStatus(userId).catch(() => null),
      runningFocus(userId),
      listEventsOfTypeSince(userId, PHONE_LOCK_EMERGENCY_EVENT, todayStart, { limit: 100 }),
    ]);
    const key = app.trim().toLowerCase();
    const sleep = wake?.sleepMinutes ?? null;
    return appLockState({
      enabled: true,
      now,
      todayStart,
      tasks,
      auto,
      doneToday: done.map((row) => ({ id: row.id, at: row.completedAt ?? now })),
      lowDay: sleep !== null && sleep > 0 && sleep < LOW_DAY_SLEEP_MINUTES,
      focus,
      emergencies: emergencies
        .filter((event) => (event.meta as { app?: string } | null)?.app?.toLowerCase() === key)
        .map((event) => event.at),
      sessions: input.sessions.filter((session) => session.app.toLowerCase() === key),
    });
  } catch (error) {
    console.error("loadAppLock failed", error);
    return appLockState({ ...OFF, now, todayStart });
  }
}
