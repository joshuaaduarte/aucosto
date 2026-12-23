"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { undoStop } from "@/lib/day-recap";
import { isStopId } from "@/lib/day-stops";
import { MAC_LOG_PREFIX, undoMacAutoLog } from "@/lib/mac-memory-data";
import { resumePhoneChange, undoPhoneChange } from "@/lib/motion-confirmations";
import { withViewer } from "@/lib/server-action";

/** Pick a timer back up from the minute the walk that interrupted it ended. */
export async function resumePhoneChangeAction(
  changeId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(100).safeParse(changeId);
  if (!parsed.success) return { ok: false, error: "Nothing to resume." };
  return withViewer(async (userId) => {
    await resumePhoneChange(userId, parsed.data);
    for (const path of ["/app", "/app/time", "/app/calendar"]) revalidatePath(path);
    return { ok: true as const };
  }, "Could not resume that.");
}

/** Take back one thing the phone's motion record changed (a stopped timer, a logged drive). */
export async function undoPhoneChangeAction(
  changeId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(100).safeParse(changeId);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    // A stop that logged itself: its entry goes and the stop asks again on Your day.
    if (isStopId(parsed.data)) await undoStop(userId, parsed.data);
    else if (parsed.data.startsWith(MAC_LOG_PREFIX)) await undoMacAutoLog(userId, parsed.data);
    else await undoPhoneChange(userId, parsed.data);
    for (const path of ["/app", "/app/time", "/app/calendar", "/app/day"]) revalidatePath(path);
    return { ok: true as const };
  }, "Could not undo that.");
}
