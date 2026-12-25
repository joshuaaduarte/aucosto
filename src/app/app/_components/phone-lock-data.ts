import "server-only";
import { LOCK_PICK_HOUR, lockPickCandidates, type AppLockState } from "@/lib/app-lock";
import { PHONE_DAY_START_HOUR } from "@/lib/app-usage";
import { localDayKey } from "@/lib/do-dates";
import { LOCKABLE_APPS } from "@/lib/phone-nudges";
import { getLockTasks } from "@/lib/services/app-lock";
import { listDoItems } from "@/lib/services/do";
import { getAppLock, hasPhoneSignals } from "@/lib/services/phone";
import { loadWorkTaskTest } from "@/lib/services/work-hours";

export type LockPick = {
  day: "today" | "tomorrow";
  dayKey: string;
  options: { id: string; title: string }[];
  pickedIds: string[];
};

export type PhoneLock = { app: string; state: AppLockState; pick: LockPick | null };

/**
 * The app lock for the hub: where today stands, and which day's tasks can be
 * picked now. Evenings offer tomorrow. Before that, today can be picked in a
 * morning with nothing chosen, or while the ones that came from the Today list
 * still hold the lock. Null when the lock is off or the phone has never sent an app signal,
 * and on any failure: the hub must never break over it.
 */
export async function loadPhoneLock(userId: string, now: Date): Promise<PhoneLock | null> {
  try {
    const [state, setUp] = await Promise.all([getAppLock(userId, now), hasPhoneSignals(userId)]);
    if (state.status === "off" || !setUp) return null;
    return { app: LOCKABLE_APPS[0], state, pick: await loadPick(userId, state, now) };
  } catch (error) {
    console.error("[hub] phone lock failed", error);
    return null;
  }
}

async function loadPick(userId: string, state: AppLockState, now: Date): Promise<LockPick | null> {
  const hour = now.getHours();
  // Past midnight is still last night's lock, and no time to plan.
  if (hour < PHONE_DAY_START_HOUR) return null;
  const swap = state.auto && state.status === "tasks";
  const day =
    hour >= LOCK_PICK_HOUR ? "tomorrow" : swap || (hour < 12 && state.tasks.length === 0) ? "today" : null;
  if (!day) return null;
  const date = new Date(now);
  if (day === "tomorrow") date.setDate(date.getDate() + 1);
  const dayKey = localDayKey(date);
  const [items, chosen, isWork] = await Promise.all([
    listDoItems(userId),
    getLockTasks(userId, dayKey),
    loadWorkTaskTest(userId),
  ]);
  const picked = day === "today" && swap ? state.tasks : chosen;
  // No work tasks for a weekend, unless they are due by then.
  const weekend = date.getDay() === 0 || date.getDay() === 6;
  const fair = items.filter(
    (item) =>
      !weekend ||
      (item.dueOn !== null && item.dueOn <= dayKey) ||
      !isWork(item),
  );
  const pickedIds = picked.map((task) => task.id);
  const options = [
    ...picked.map(({ id, title }) => ({ id, title })),
    ...lockPickCandidates(fair, dayKey)
      .filter((item) => !pickedIds.includes(item.id))
      .map(({ id, title }) => ({ id, title })),
  ];
  return options.length > 0 ? { day, dayKey, options, pickedIds } : null;
}
