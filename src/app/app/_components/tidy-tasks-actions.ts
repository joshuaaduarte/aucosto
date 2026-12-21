"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { applyLaterCap, dismissTaskSink, snoozeLaterCap, undoTaskSink } from "@/lib/services/do/tidy";

const EventId = z.string().min(1).max(100);
const TaskIds = z.array(z.string().min(1).max(100)).min(1).max(500).optional();

function revalidate() {
  revalidatePath("/app");
  revalidatePath("/app/do");
}

/** Move a tidy-up's tasks (all, or the ones given) back to their lanes. */
export async function undoTidyAction(
  eventId: string,
  taskIds?: string[],
): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  const id = EventId.safeParse(eventId);
  const ids = TaskIds.safeParse(taskIds);
  if (!id.success || !ids.success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    const moved = await undoTaskSink(userId, id.data, ids.data);
    revalidate();
    return { ok: true as const, moved };
  }, "Could not move them back.");
}

/** "OK": hide the line. */
export async function dismissTidyAction(eventId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = EventId.safeParse(eventId);
  if (!id.success) return { ok: false, error: "Nothing to hide." };
  return withViewer(async (userId) => {
    await dismissTaskSink(userId, id.data);
    revalidate();
    return { ok: true as const };
  }, "Could not hide that.");
}

/** Later cap: move everything past the newest ten Later tasks to Someday. */
export async function applyLaterCapAction(): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  return withViewer(async (userId) => {
    const moved = await applyLaterCap(userId);
    revalidate();
    return { ok: true as const, moved };
  }, "Could not move them.");
}

/** "Not now" on the Later cap offer. */
export async function snoozeLaterCapAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  return withViewer(async (userId) => {
    await snoozeLaterCap(userId);
    revalidate();
    return { ok: true as const };
  }, "Could not hide that.");
}
