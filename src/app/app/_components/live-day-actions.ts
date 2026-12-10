"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import {
  applyLiveShift,
  dismissLiveShift,
  setBlockFixed,
  undoLiveShift,
} from "@/lib/services/live-day";

function revalidateDay() {
  for (const path of ["/app", "/app/calendar", "/app/plan"]) revalidatePath(path);
}

/** "Shift the rest": apply the live forecast to the blocks still ahead. */
export async function shiftRestAction(): Promise<
  { ok: true; batchId: string; moved: number; tomorrow: number } | { ok: false; error: string }
> {
  return withViewer(async (userId) => {
    const result = await applyLiveShift(userId);
    revalidateDay();
    return {
      ok: true as const,
      batchId: result.batchId,
      moved: result.moved.length,
      tomorrow: result.tomorrow.length,
    };
  }, "Could not shift the day.");
}

/** Take a shift back. */
export async function undoShiftAction(
  batchId: string,
): Promise<{ ok: true; restored: number; kept: number } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(100).safeParse(batchId);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    const result = await undoLiveShift(userId, parsed.data);
    revalidateDay();
    return { ok: true as const, ...result };
  }, "Could not undo that.");
}

/** "Keep my times": leave the plan as written and stop asking for now. */
export async function keepTimesAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  return withViewer(async (userId) => {
    await dismissLiveShift(userId);
    revalidateDay();
    return { ok: true as const };
  }, "Could not save that.");
}

/** Flip a block between fixed and flexible. */
export async function setBlockFixedAction(
  blockId: string,
  fixed: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z
    .object({ blockId: z.string().min(1).max(200), fixed: z.boolean() })
    .safeParse({ blockId, fixed });
  if (!parsed.success) return { ok: false, error: "That block doesn't look right." };
  return withViewer(async (userId) => {
    await setBlockFixed(userId, parsed.data.blockId, parsed.data.fixed);
    revalidateDay();
    return { ok: true as const };
  }, "Could not change that.");
}
