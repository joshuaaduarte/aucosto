"use server";

import { revalidatePath } from "next/cache";
import { deletedTaskSchema, type DeletedTask } from "@/lib/deleted-rows";
import { z } from "zod";
import { DO_LANES, DO_STATUSES } from "@/lib/do";
import { processMentions } from "@/lib/mention-processor";
import {
  createDoItem,
  deleteDoItem,
  restoreDoItem,
  getDoItemSummary,
  reflectOnDoItemSession,
  startTimerForDoItem,
  updateDoItem,
} from "@/lib/services/do";
import { createCalendarItem } from "@/lib/services/calendar";
import { getRunningEntry, stopRunning } from "@/lib/services/time";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { windowFromFormData } from "@/lib/wall-clock";

const laneEnum = z.enum(DO_LANES);
const statusEnum = z.enum(DO_STATUSES);

const doSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  bucket: z.string().trim().max(80).nullable(),
  projectId: z.string().trim().max(80).nullable(),
  lane: laneEnum.default("next"),
  status: statusEnum.default("ready"),
  estimatedMinutes: z.coerce.number().int().positive().max(24 * 60).nullable(),
  actualMinutes: z.coerce.number().int().positive().max(24 * 60).nullable(),
  notes: z.string().trim().max(600).nullable(),
});

export type DoState = { error?: string } | undefined;

/**
 * Date fields from a form: undefined when the field isn't on the form,
 * null when it is empty (clears it). The service validates the values.
 */
function dateFields(formData: FormData) {
  const read = (key: string) => {
    if (!formData.has(key)) return undefined;
    const value = String(formData.get(key) ?? "").trim();
    return value ? value.slice(0, 40) : null;
  };
  return { startOn: read("startOn"), dueOn: read("dueOn"), repeat: read("repeat") };
}

function revalidateDo() {
  revalidatePath("/app");
  revalidatePath("/app/do");
  revalidatePath("/app/habits");
  revalidatePath("/app/calendar");
  revalidatePath("/app/time");
}

function nullableString(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value.length > 0 ? value : null;
}

function nullableNumber(formData: FormData, key: string) {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export async function createDoItemAction(
  _prev: DoState,
  formData: FormData,
): Promise<DoState> {
  const userId = await resolveActiveUserId();
  const parsed = doSchema.safeParse({
    title: formData.get("title") ?? "",
    bucket: nullableString(formData, "bucket"),
    projectId: nullableString(formData, "projectId"),
    lane: formData.get("lane") ?? "next",
    status: "ready",
    estimatedMinutes: nullableNumber(formData, "estimatedMinutes"),
    actualMinutes: null,
    notes: nullableString(formData, "notes"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid task." };
  }

  let item;
  try {
    item = await createDoItem(userId, { ...parsed.data, ...dateFields(formData) });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not add the task." };
  }
  if (parsed.data.notes) {
    try {
      await processMentions(
        userId,
        parsed.data.notes,
        "do",
        item.id,
        "notes",
        `Mentioned in task: ${item.title}`,
      );
    } catch (e) {
      console.error("[do] mention processing failed", e);
    }
  }
  revalidateDo();
}

export async function updateDoItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const parsed = doSchema.safeParse({
    title: formData.get("title") ?? "",
    bucket: nullableString(formData, "bucket"),
    projectId: nullableString(formData, "projectId"),
    lane: formData.get("lane") ?? "next",
    status: (formData.get("status") as string) ?? "ready",
    estimatedMinutes: nullableNumber(formData, "estimatedMinutes"),
    actualMinutes: nullableNumber(formData, "actualMinutes"),
    notes: nullableString(formData, "notes"),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid task.");
  }

  const updated = await updateDoItem(userId, id, { ...parsed.data, ...dateFields(formData) });
  if (updated && parsed.data.notes) {
    try {
      await processMentions(
        userId,
        parsed.data.notes,
        "do",
        updated.id,
        "notes",
        `Mentioned in task: ${updated.title}`,
      );
    } catch (e) {
      console.error("[do] mention processing failed", e);
    }
  }
  revalidateDo();
}

export async function completeDoItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const actualMinutes = nullableNumber(formData, "actualMinutes");
  const running = await getRunningEntry(userId);

  if (running?.doItem?.id === id) {
    const summary = await getDoItemSummary(userId, id);
    const startedAtMs = running.startedAt.getTime();
    const elapsedMinutes = Math.max(
      5,
      Math.round((Date.now() - startedAtMs) / 60000 / 5) * 5,
    );
    await stopRunning(userId);
    await reflectOnDoItemSession(userId, id, {
      outcome: "done",
      actualMinutes:
        actualMinutes ?? (summary ? summary.trackedMinutes + elapsedMinutes : elapsedMinutes),
    });
    revalidateDo();
    return;
  }

  await reflectOnDoItemSession(userId, id, { outcome: "done", actualMinutes });
  revalidateDo();
}

export async function reopenDoItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  await updateDoItem(userId, id, { status: "ready" });
  revalidateDo();
}

const undoCompleteSchema = z.object({
  id: z.string().min(1),
  status: z.enum(DO_STATUSES).exclude(["done"]).catch("ready"),
  actualMinutes: z.number().int().positive().nullable(),
});

/** Undo on "Done: …": the task goes back to exactly how it was. */
export async function undoCompleteDoItemAction(input: {
  id: string;
  status: string;
  actualMinutes: number | null;
}) {
  const userId = await resolveActiveUserId();
  const { id, status, actualMinutes } = undoCompleteSchema.parse(input);
  await updateDoItem(userId, id, { status, actualMinutes });
  revalidateDo();
}

export async function deleteDoItemAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const deleted = await deleteDoItem(userId, id);
  revalidateDo();
  return deleted;
}

/** Undo on "Deleted …": the task comes back as it was. */
export async function restoreDoItemAction(deleted: DeletedTask) {
  const userId = await resolveActiveUserId();
  await restoreDoItem(userId, deletedTaskSchema.parse(deleted));
  revalidateDo();
}

export async function startDoItemTimerAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  await startTimerForDoItem(userId, id);
  revalidateDo();
}

export async function reflectDoItemSessionAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const outcome = String(formData.get("outcome") ?? "continue");
  if (outcome !== "done" && outcome !== "continue" && outcome !== "waiting") {
    throw new Error("Invalid reflection outcome.");
  }
  await reflectOnDoItemSession(userId, id, {
    outcome,
    actualMinutes: nullableNumber(formData, "actualMinutes"),
    remainingMinutes: nullableNumber(formData, "remainingMinutes"),
    notes: nullableString(formData, "notes"),
  });
  revalidateDo();
}

export type ScheduleDoItemState = { error?: string } | undefined;

// Put a task on the calendar as a linked block (sourceTool "do"), then mark
// it scheduled. Completing the block later syncs back to the task.
export async function scheduleDoItemAction(
  _prev: ScheduleDoItemState,
  formData: FormData,
): Promise<ScheduleDoItemState> {
  let userId: string;
  try {
    userId = await resolveActiveUserId();
  } catch {
    return { error: "Not signed in." };
  }

  const id = String(formData.get("id") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  if (!id || !title) {
    return { error: "Missing task." };
  }

  const window = windowFromFormData(formData);
  if (!window) {
    return { error: "Date and time are required." };
  }

  try {
    await createCalendarItem(userId, {
      title,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
      kind: "block",
      status: "confirmed",
      sourceTool: "do",
      sourceRefId: id,
    });
    await updateDoItem(userId, id, { status: "scheduled" });
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not schedule.",
    };
  }

  revalidateDo();
  return undefined;
}

const DatesPatch = z.object({
  startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  repeat: z.string().max(40).nullable().optional(),
});

/** Snooze ("Tomorrow", "This weekend", "Next week") or clear a task's date. */
export async function setDoItemDatesAction(
  id: string,
  patch: z.input<typeof DatesPatch>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = DatesPatch.safeParse(patch);
  if (!parsed.success || !id) return { ok: false, error: "That date doesn't look right." };
  try {
    const userId = await resolveActiveUserId();
    const updated = await updateDoItem(userId, id, parsed.data);
    if (!updated) return { ok: false, error: "That task is gone." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not change the date." };
  }
  revalidateDo();
  return { ok: true };
}
