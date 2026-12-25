"use server";

import { revalidatePath } from "next/cache";
import { deletedBlockSchema, type DeletedBlock } from "@/lib/deleted-rows";
import { redirect } from "next/navigation";
import * as timeService from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";
import {
  createCalendarItem,
  deleteCalendarItem,
  restoreCalendarItem,
  updateCalendarItem,
} from "@/lib/services/calendar";
import { processMentions } from "@/lib/mention-processor";
import { updateDoItem } from "@/lib/services/do";
import { windowFromFormData } from "@/lib/wall-clock";
import { listHabits, logHabitProgress, startTimerForHabit } from "@/lib/services/habits";
import { resolveActiveUserId } from "@/lib/viewer-context";

function revalidateCalendar() {
  revalidatePath("/app");
  revalidatePath("/app/calendar");
}

function parseOptionalString(value: FormDataEntryValue | null) {
  const normalized = String(value ?? "").trim();
  return normalized.length > 0 ? normalized : null;
}

function parseRecurrenceRule(formData: FormData) {
  const repeat = parseOptionalString(formData.get("repeat"));
  if (!repeat || repeat === "none") return null;
  const until = parseOptionalString(formData.get("repeatUntil"));
  const untilIso = until ? new Date(`${until}T23:59:59`).toISOString() : null;
  if (repeat === "daily") return { frequency: "daily" as const, until: untilIso };
  if (repeat === "monthly") return { frequency: "monthly" as const, until: untilIso };
  if (repeat === "weekdays") {
    return { frequency: "weekly" as const, weekdays: [1, 2, 3, 4, 5], until: untilIso };
  }
  if (repeat === "custom") {
    const weekdays = formData
      .getAll("repeatWeekdays")
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6);
    return { frequency: "weekly" as const, weekdays, until: untilIso };
  }
  return { frequency: "weekly" as const, until: untilIso };
}

export async function createCalendarBlockAction(formData: FormData): Promise<{ id: string; title: string }> {
  const userId = await resolveActiveUserId();
  const title = String(formData.get("title") ?? "");
  const doItemId = parseOptionalString(formData.get("doItemId"));
  const habitId = parseOptionalString(formData.get("habitId"));
  const categoryId = parseOptionalString(formData.get("categoryId"));
  const notes = parseOptionalString(formData.get("notes"));
  const location = parseOptionalString(formData.get("location"));

  const window = windowFromFormData(formData);
  if (!window) {
    throw new Error("Date and time are required.");
  }

  const item = await createCalendarItem(userId, {
    title,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    notes,
    location,
    categoryId,
    kind: "block",
    status: "confirmed",
    sourceTool: doItemId ? "do" : habitId ? "habit" : null,
    sourceRefId: doItemId ?? habitId,
    recurrenceRule: parseRecurrenceRule(formData),
  });
  if (doItemId) {
    await updateDoItem(userId, doItemId, { status: "scheduled" });
  }
  if (notes) {
    try {
      await processMentions(
        userId,
        notes,
        "calendar",
        item.id,
        "notes",
        `Mentioned in calendar event: ${item.title}`,
        item.startsAt,
      );
    } catch (e) {
      console.error("[calendar] mention processing failed", e);
    }
  }

  revalidateCalendar();
  return { id: item.id, title: item.title };
}

export async function completeCalendarItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const item = await updateCalendarItem(userId, id, { status: "done" });
  if (item?.sourceTool === "do" && item.sourceRefId) {
    await updateDoItem(userId, item.sourceRefId, { status: "done" });
  }
  if (item?.sourceTool === "habit" && item.sourceRefId) {
    const habits = await listHabits(userId, { includeArchived: true });
    const habit = habits.find(
      (candidate) => candidate.id === item.sourceRefId && !candidate.archivedAt,
    );
    if (habit) {
      const remaining =
        habit.cadence === "weekly"
          ? Math.max(0, habit.targetCount - habit.progressThisWeek)
          : Math.max(0, habit.targetCount - habit.progressToday);

      if (remaining > 0) {
        await logHabitProgress(userId, item.sourceRefId, {
          quantity: habit.goalUnit === "minutes" ? Math.max(5, remaining) : remaining,
          notes: "Completed from Calendar.",
        });
      }
    }
  }
  revalidateCalendar();
}

export async function updateCalendarBlockAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "");
  const notes = parseOptionalString(formData.get("notes"));
  const location = parseOptionalString(formData.get("location"));
  // The edit sheet always submits the categoryId field (empty = clear), so
  // read it as a tri-state: present field → set/clear; absent → leave alone.
  const categoryId = formData.has("categoryId")
    ? parseOptionalString(formData.get("categoryId"))
    : undefined;

  const window = windowFromFormData(formData);
  if (!window) {
    throw new Error("Date and time are required.");
  }

  const updatedItem = await updateCalendarItem(userId, id, {
    title,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    notes,
    location,
    categoryId,
    status: "confirmed",
    recurrenceRule: parseRecurrenceRule(formData),
  });
  if (updatedItem && notes) {
    try {
      await processMentions(
        userId,
        notes,
        "calendar",
        updatedItem.id,
        "notes",
        `Mentioned in calendar event: ${updatedItem.title}`,
        updatedItem.startsAt,
      );
    } catch (e) {
      console.error("[calendar] mention processing failed", e);
    }
  }
  revalidateCalendar();
}

export async function moveCalendarItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");

  const window = windowFromFormData(formData);
  if (!window) {
    throw new Error("Date and time are required.");
  }

  await updateCalendarItem(userId, id, {
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    status: "confirmed",
  });
  revalidateCalendar();
}

export async function startTimerFromCalendarItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "");
  const doItemId = parseOptionalString(formData.get("doItemId"));
  const habitId = parseOptionalString(formData.get("habitId"));

  if (habitId) {
    await startTimerForHabit(userId, habitId);
  } else {
    const entry = await timeService.startEntry(userId, { label: title, doItemId });
    // Tie the timer to the block it was started from, so the block reads as
    // worked. The timer matters more than the link: never fail the start.
    try {
      await setEntryCalendarLink(userId, entry.id, id);
    } catch (error) {
      console.error("[calendar] could not link the timer to its block", error);
    }
  }
  if (doItemId) {
    await updateDoItem(userId, doItemId, { status: "in_progress" });
  }
  await updateCalendarItem(userId, id, { status: "confirmed" });
  revalidateCalendar();
  revalidatePath("/app/time");
  redirect("/app/time");
}

// Habit ghost block → start a live timer for the habit, then jump to the time
// page where the running controls live (mirrors startTimerFromCalendarItem).
export async function startHabitTimerAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const habitId = parseOptionalString(formData.get("habitId"));
  if (!habitId) {
    throw new Error("Missing habit id.");
  }
  await startTimerForHabit(userId, habitId);
  revalidateCalendar();
  revalidatePath("/app/time");
  redirect("/app/time");
}

// Habit ghost block → log the reminder window as a completed time entry on that
// day, linked back to the habit so it counts toward progress/streaks.
export async function logHabitBlockDoneAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const habitId = parseOptionalString(formData.get("habitId"));
  const title = String(formData.get("title") ?? "").trim();
  const category = parseOptionalString(formData.get("category"));
  const startIso = String(formData.get("startIso") ?? "");
  const endIso = String(formData.get("endIso") ?? "");
  if (!habitId || !title) {
    throw new Error("Missing habit.");
  }

  await timeService.createPastEntry(userId, {
    label: title,
    category: category ?? "habit",
    habitId,
    startedAt: new Date(startIso),
    endedAt: new Date(endIso),
  });

  revalidateCalendar();
  revalidatePath("/app/time");
}

export async function deleteCalendarItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  // The series is the row its days repeat from. When that is already gone,
  // what's left to delete is this one day.
  const series = formData.get("scope") === "series";
  const seriesId = parseOptionalString(formData.get("seriesId")) ?? id.split("::")[0]!;
  const deleted =
    (series ? await deleteCalendarItem(userId, seriesId) : null) ??
    (series && seriesId === id ? null : await deleteCalendarItem(userId, id));
  revalidateCalendar();
  return deleted;
}

/** Undo on "Deleted …": the block (or that day of a repeating one) comes back. */
export async function restoreCalendarItemAction(deleted: DeletedBlock) {
  const userId = await resolveActiveUserId();
  await restoreCalendarItem(userId, deletedBlockSchema.parse(deleted));
  revalidateCalendar();
}

/**
 * Drag on the timeline: a planned block moved or stretched. Only the window
 * changes (status, title and notes stay, so a done block stays done). The
 * client sends absolute ISO times worked out in the browser. Returns the id
 * the block has now (moving one day of a repeating block makes its own copy)
 * so the Undo can move that one back.
 */
export async function dragCalendarItemAction(input: {
  id: string;
  startIso: string;
  endIso: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const userId = await resolveActiveUserId();
    const id = String(input?.id ?? "").slice(0, 200);
    const startsAt = new Date(String(input?.startIso ?? ""));
    const endsAt = new Date(String(input?.endIso ?? ""));
    const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
    if (!id || Number.isNaN(minutes) || minutes < 5 || minutes > 24 * 60) {
      return { ok: false, error: "Those times don't look right." };
    }
    const item = await updateCalendarItem(userId, id, { startsAt, endsAt });
    if (!item) return { ok: false, error: "That block is gone." };
    revalidateCalendar();
    return { ok: true, id: item.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not move that." };
  }
}
