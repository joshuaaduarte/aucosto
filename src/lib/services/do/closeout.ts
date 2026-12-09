// Tracked work offers to close tasks: finished time entries from today or
// yesterday that look like an open Today task become "Done with …?" rows in
// the hub's "Did these happen?" card. Done completes the task (and links the
// matching entries to it); Not yet hides the offer for the rest of the day.
// Never completes anything without the tap.

import "server-only";

import { requireCan } from "@/lib/auth/can";
import { CLOSEOUT_DISMISSED_EVENT, closeoutOffers, type CloseoutOffer } from "@/lib/do-closeout";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listCompletedSince, updateEntry } from "@/lib/services/time";
import { listDoItems } from "./reads";
import { reflectOnDoItemSession } from "./mutations";

function startOfDay(now: Date, daysBack = 0): Date {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - daysBack);
  return day;
}

/** Offers for open Today tasks. Cosmetic: empty on failure. */
export async function loadCloseoutOffers(userId: string, now: Date = new Date()): Promise<CloseoutOffer[]> {
  requireCan(userId, "do", "read");
  try {
    const [tasks, entries, dismissals] = await Promise.all([
      listDoItems(userId, { includeDone: false }),
      listCompletedSince(userId, startOfDay(now, 1)),
      listEventsOfTypeSince(userId, CLOSEOUT_DISMISSED_EVENT, startOfDay(now), { limit: 200 }),
    ]);
    const todayTasks = tasks.filter(
      (task) => task.effectiveLane === "today" && task.status !== "done" && task.status !== "waiting",
    );
    if (todayTasks.length === 0) return [];
    return closeoutOffers(
      entries.map((entry) => ({
        id: entry.id,
        label: entry.label,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        doItemId: entry.doItemId,
      })),
      todayTasks.map((task) => ({ id: task.id, title: task.title })),
      { dismissedTaskIds: new Set(dismissals.map((event) => event.refId).filter((id): id is string => Boolean(id))) },
    );
  } catch (error) {
    console.error("[do] loadCloseoutOffers failed", error);
    return [];
  }
}

/**
 * "Done": link the matching entries to the task (only the task link changes,
 * never their times) and complete it through the usual path.
 */
export async function confirmCloseout(userId: string, taskId: string, now: Date = new Date()): Promise<void> {
  requireCan(userId, "do", "write");
  // Re-read the offer here rather than trusting entry ids from the browser.
  const offer = (await loadCloseoutOffers(userId, now)).find((row) => row.taskId === taskId);
  const entryIds = offer?.unlinkedEntryIds ?? [];
  for (const entryId of entryIds) {
    try {
      await updateEntry(userId, entryId, { doItemId: taskId });
    } catch (error) {
      console.error("[do] could not link entry to task", { entryId, taskId }, error);
    }
  }
  const done = await reflectOnDoItemSession(userId, taskId, { outcome: "done" });
  if (!done) throw new Error("That task is gone.");
}

/** "Not yet": hide this task's offer for the rest of today. */
export async function dismissCloseout(userId: string, taskId: string, now: Date = new Date()): Promise<void> {
  requireCan(userId, "do", "write");
  await recordEvent({
    userId,
    tool: "do",
    type: CLOSEOUT_DISMISSED_EVENT,
    refId: taskId,
    meta: { day: startOfDay(now).toLocaleDateString("en-CA") },
  });
}
