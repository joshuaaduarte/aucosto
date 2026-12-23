// The iPhone's "Aucosto" Reminders list → tasks. "Hey Siri, add call the
// dentist to my Aucosto list" lands in the Do List the next time the app
// opens. Which reminders become tasks, and which get ticked off on the phone,
// is decided here.
//
// A reminder with nothing left to do on the phone is ticked off once copied,
// so there is one list to keep. One with a date or an alert stays, so iOS
// still alerts; ticking it off in either app finishes it in both. Repeating
// reminders are left alone: iOS runs those better than a one-off task.
//
// Pure: no DB. Tested in tests/phone-reminders.test.ts. Service:
// src/lib/services/phone-reminders.ts.

export type PhoneReminder = {
  id: string;
  title: string;
  notes?: string | null;
  completed: boolean;
  repeats: boolean;
  alerts: boolean;
  /** Local "YYYY-MM-DD". */
  dueOn?: string | null;
  /** Local "HH:MM". */
  dueTime?: string | null;
};

export type ReminderPlan = {
  /** Not seen before: make a task. */
  create: PhoneReminder[];
  /** Ticked off in Reminders: finish these tasks. */
  finish: string[];
  /** Tick these off on the phone. */
  complete: string[];
};

const staysOnPhone = (reminder: PhoneReminder) => reminder.alerts || Boolean(reminder.dueOn);

/**
 * `known` maps a reminder already copied to its task; `openTasks` holds the
 * ids of tasks still open (a finished or deleted task is not in it).
 */
export function planReminders(reminders: PhoneReminder[], known: Map<string, string>, openTasks: Set<string>): ReminderPlan {
  const plan: ReminderPlan = { create: [], finish: [], complete: [] };
  const seen = new Set<string>();
  for (const reminder of reminders) {
    if (seen.has(reminder.id)) continue;
    seen.add(reminder.id);
    const taskId = known.get(reminder.id);
    if (!taskId) {
      if (!reminder.completed && !reminder.repeats && reminder.title.trim()) plan.create.push(reminder);
      continue;
    }
    const open = openTasks.has(taskId);
    if (reminder.completed) {
      // Copied and ticked off by Aucosto itself: that says nothing about the task.
      if (open && staysOnPhone(reminder)) plan.finish.push(taskId);
    } else if (!open || !staysOnPhone(reminder)) {
      plan.complete.push(reminder.id);
    }
  }
  return plan;
}

/** The task a reminder becomes. */
export function taskFromReminder(reminder: PhoneReminder): { title: string; notes: string | null; startOn: string | null } {
  const day = reminder.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(reminder.dueOn) ? reminder.dueOn : null;
  const at = day && reminder.dueTime && /^\d{2}:\d{2}$/.test(reminder.dueTime) ? `iPhone reminder at ${clock(reminder.dueTime)}` : null;
  const notes = [reminder.notes?.trim(), at].filter(Boolean).join("\n") || null;
  return { title: reminder.title.trim(), notes, startOn: day };
}

function clock(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
