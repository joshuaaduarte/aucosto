// What the iPhone app's buttons do: Start / Stop / Next on the lock screen,
// Control Center and the Action button; ticking tasks, habits and Home list
// items in widgets; the answers on notifications ("Done", "15 more", "Yes,
// log them"). Shared by /api/device/* routes so each button behaves the same
// wherever it lives. Offline taps arrive later with `at`, the time of the tap.
//
// A cross-tool orchestrator: composes services only, never prisma.

import "server-only";
import { getRunningEntry, listRecentEntries, startEntry, stopRunning } from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";
import { listHabits, logHabitProgress, startTimerForHabit } from "@/lib/services/habits";
import { updateDoItem } from "@/lib/services/do";
import { setHomeListItemChecked } from "@/lib/services/home";
import { recordEvent } from "@/lib/services/events";
import { confirmCalendarEvent, skipCalendarEvent } from "@/lib/event-confirmations";
import { isVisitId } from "@/lib/location-visits";
import { confirmVisit, skipVisit } from "@/lib/visit-confirmations";
import { blockCategoryName, loadDeviceBlocks } from "@/lib/device-today";
import { categoryForLabel, pickBlockToStart, tapTime, type DeviceBlock } from "@/lib/native-timer";
import { OVERRUN_SNOOZED_EVENT } from "@/lib/timer-overrun";
import { planDays } from "@/lib/day-builder-data";
import type { ViewerContext } from "@/lib/viewer-context";


export type DeviceActionResult = { ok: true; message: string } | { ok: false; error: string };



async function startFromBlock(
  userId: string,
  block: DeviceBlock,
  startedAt: Date | undefined,
): Promise<void> {
  let entryId: string | null = null;
  if (block.sourceTool === "habit" && block.sourceRefId && !startedAt) {
    const entry = await startTimerForHabit(userId, block.sourceRefId);
    entryId = entry?.id ?? null;
  }
  if (!entryId) {
    const entry = await startEntry(userId, {
      label: block.title,
      category: await blockCategoryName(userId, block.id),
      doItemId: block.sourceTool === "do" ? block.sourceRefId : null,
      habitId: block.sourceTool === "habit" ? block.sourceRefId : null,
      startedAt,
      source: "phone_button",
    });
    entryId = entry.id;
  }
  try {
    await setEntryCalendarLink(userId, entryId, block.id);
  } catch (error) {
    console.error("[device-actions] block link failed", error);
  }
  if (block.sourceTool === "do" && block.sourceRefId) {
    await updateDoItem(userId, block.sourceRefId, { status: "in_progress" }).catch(() => null);
  }
}

export async function runTimerAction(
  viewer: ViewerContext,
  input: { action: "start" | "stop" | "next" | "toggle"; blockId?: string | null; label?: string | null; at?: string | null },
  now: Date = new Date(),
): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "Timers are on the owner's account." };
  const userId = viewer.effectiveUserId;
  const at = tapTime(input.at, now);
  const running = await getRunningEntry(userId);

  let action = input.action;
  if (action === "toggle") action = running ? "stop" : "start";

  if (action === "stop") {
    if (!running) return { ok: true, message: "No timer was running." };
    await stopRunning(userId, at && at > running.startedAt ? at : undefined);
    return { ok: true, message: `Stopped ${running.label}.` };
  }

  if (input.label && !input.blockId) {
    // Same name as before → same category (widget quick starts, Siri).
    const recent = await listRecentEntries(userId, { limit: 200 }).catch(() => []);
    await startEntry(userId, {
      label: input.label.slice(0, 120),
      category: categoryForLabel(input.label, recent),
      startedAt: at,
      source: "phone_button",
    });
    return { ok: true, message: `Started ${input.label}.` };
  }

  const blocks = await loadDeviceBlocks(userId, now);
  let block: DeviceBlock | null = null;
  if (input.blockId) {
    block = blocks.find((candidate) => candidate.id === input.blockId) ?? null;
    if (!block) return { ok: false, error: "That block isn't on today's plan any more." };
  } else {
    block = pickBlockToStart(
      blocks,
      at ?? now,
      action === "next" && running
        ? { blockId: running.calendarEventId ?? null, startedAt: running.startedAt }
        : null,
    );
  }
  if (!block) {
    return {
      ok: false,
      error: action === "next" ? "Nothing else is planned today." : "Nothing is planned right now.",
    };
  }
  await startFromBlock(userId, block, at);
  return { ok: true, message: `Started ${block.title}.` };
}

/** "15 more minutes" on a running-long notification. */
export async function snoozeOverrun(
  viewer: ViewerContext,
  input: { entryId: string; minutes: number },
  now: Date = new Date(),
): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "Timers are on the owner's account." };
  const minutes = Math.min(120, Math.max(5, Math.round(input.minutes)));
  await recordEvent({
    userId: viewer.effectiveUserId,
    tool: "time",
    type: OVERRUN_SNOOZED_EVENT,
    refId: input.entryId,
    meta: { minutes, until: new Date(now.getTime() + minutes * 60_000).toISOString() },
  });
  return { ok: true, message: `I'll ask again in ${minutes} minutes.` };
}

export async function completeTask(viewer: ViewerContext, taskId: string): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "Tasks are on the owner's account." };
  const item = await updateDoItem(viewer.effectiveUserId, taskId, { status: "done" });
  return item ? { ok: true, message: `Done: ${item.title}` } : { ok: false, error: "Task not found." };
}

export async function logHabit(viewer: ViewerContext, habitId: string): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "Habits are on the owner's account." };
  const userId = viewer.effectiveUserId;
  const habit = (await listHabits(userId)).find((candidate) => candidate.id === habitId);
  if (!habit) return { ok: false, error: "Habit not found." };
  if (habit.completedToday) return { ok: true, message: `${habit.title} is already done today.` };
  const remaining =
    habit.cadence === "weekly"
      ? Math.max(1, habit.targetCount - habit.progressThisWeek)
      : Math.max(1, habit.targetCount - habit.progressToday);
  await logHabitProgress(userId, habitId, {
    quantity: habit.goalUnit === "count" ? 1 : remaining,
    notes: null,
    mode: "full",
  });
  return { ok: true, message: `Logged ${habit.title}.` };
}

export async function setHomeItem(
  viewer: ViewerContext,
  itemId: string,
  checked: boolean,
): Promise<DeviceActionResult> {
  await setHomeListItemChecked(viewer.homeUserId, viewer.ownerUserId, itemId, checked);
  return { ok: true, message: checked ? "Ticked off." : "Back on the list." };
}

/** "Did these happen?" from a notification: log them all, or skip them all. */
export async function answerConfirmations(
  viewer: ViewerContext,
  input: { ids: string[]; yes: boolean },
  now: Date = new Date(),
): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "That's on the owner's account." };
  const userId = viewer.effectiveUserId;
  let done = 0;
  for (const id of input.ids.slice(0, 30)) {
    try {
      if (input.yes) {
        if (isVisitId(id)) await confirmVisit(userId, id);
        else await confirmCalendarEvent(userId, id, now);
      } else if (isVisitId(id)) {
        await skipVisit(userId, id);
      } else {
        await skipCalendarEvent(userId, id);
      }
      done += 1;
    } catch (error) {
      console.error("[device-actions] confirmation failed", { id }, error);
    }
  }
  return {
    ok: true,
    message: input.yes ? `Logged ${done} as time.` : `Skipped ${done}.`,
  };
}

/** "Use my usual day" on the evening notification: the built plan for tomorrow, as drafts. */
export async function draftTomorrow(viewer: ViewerContext, now: Date = new Date()): Promise<DeviceActionResult> {
  if (viewer.role !== "owner") return { ok: false, error: "Plans are on the owner's account." };
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(12, 0, 0, 0);
  const [planned] = await planDays(viewer.effectiveUserId, tomorrow, { days: 1, now });
  return planned
    ? { ok: true, message: `Drafted ${planned.added} blocks for tomorrow.` }
    : { ok: false, error: "Nothing to draft for tomorrow. Open the app to plan it." };
}
