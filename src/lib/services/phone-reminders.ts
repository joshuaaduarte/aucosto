// Applies the phone's "Aucosto" Reminders list to the Do List (rules:
// src/lib/phone-reminders.ts). Which reminder became which task is event-log
// only: `do.reminder_copied`, refId = reminder id. Composes the do service.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { planReminders, taskFromReminder, type PhoneReminder } from "@/lib/phone-reminders";
import { createDoItem, listDoItems, updateDoItem } from "@/lib/services/do";
import { listEventsForRefs, recordEvent } from "@/lib/services/events";

const COPIED = "do.reminder_copied";

export type ReminderSyncResult = {
  created: number;
  finished: number;
  /** Reminders the phone should tick off. */
  complete: string[];
};

export async function syncPhoneReminders(userId: string, reminders: PhoneReminder[]): Promise<ReminderSyncResult> {
  requireCan(userId, "do", "write");
  const [copied, open] = await Promise.all([
    listEventsForRefs(userId, COPIED, [...new Set(reminders.map((reminder) => reminder.id))]),
    listDoItems(userId),
  ]);
  const known = new Map(
    copied.flatMap((event) => {
      const taskId = (event.meta as { taskId?: unknown } | null)?.taskId;
      return event.refId && typeof taskId === "string" ? [[event.refId, taskId] as const] : [];
    }),
  );
  const openIds = new Set(open.map((item) => item.id));
  const first = planReminders(reminders, known, openIds);
  for (const reminder of first.create) {
    const item = await createDoItem(userId, { ...taskFromReminder(reminder), lane: "today" });
    await recordEvent({ userId, tool: "do", type: COPIED, refId: reminder.id, meta: { taskId: item.id } });
    known.set(reminder.id, item.id);
    openIds.add(item.id);
  }
  for (const taskId of first.finish) await updateDoItem(userId, taskId, { status: "done" });
  // Planned again so what was just copied is ticked off in the same visit.
  return { created: first.create.length, finished: first.finish.length, complete: planReminders(reminders, known, openIds).complete };
}
