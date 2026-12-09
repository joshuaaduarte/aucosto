"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { confirmCalendarEvent, skipCalendarEvent } from "@/lib/event-confirmations";
import { confirmHealthBlock, skipHealthBlock } from "@/lib/health-confirmations";
import { isHealthBlockId } from "@/lib/health-sync";
import { isVisitId } from "@/lib/location-visits";
import { confirmMotionTrip, skipMotionTrip } from "@/lib/motion-confirmations";
import { isMotionTripId } from "@/lib/motion-trips";
import { confirmVisit, skipVisit } from "@/lib/visit-confirmations";
import { confirmCloseout, dismissCloseout } from "@/lib/services/do/closeout";

const Ids = z.array(z.string().min(1).max(200)).min(1).max(30);

function revalidate() {
  revalidatePath("/app");
  revalidatePath("/app/time");
  revalidatePath("/app/calendar");
}

/** Log each ended event as a linked time entry. Partial success is reported. */
export async function confirmEventsAction(
  ids: string[],
): Promise<{ ok: true; logged: number; failed: number } | { ok: false; error: string }> {
  const parsed = Ids.safeParse(ids);
  if (!parsed.success) return { ok: false, error: "Nothing to log." };
  return withViewer(async (userId) => {
    let logged = 0;
    let failed = 0;
    for (const id of parsed.data) {
      try {
        if (isVisitId(id)) await confirmVisit(userId, id);
        else if (isHealthBlockId(id)) await confirmHealthBlock(userId, id);
        else if (isMotionTripId(id)) await confirmMotionTrip(userId, id);
        else await confirmCalendarEvent(userId, id);
        logged += 1;
      } catch (error) {
        failed += 1;
        console.error("[confirm-events] confirm failed", { id }, error);
      }
    }
    revalidate();
    return { ok: true as const, logged, failed };
  }, "Could not log those events.");
}

export async function skipEventAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(200).safeParse(id);
  if (!parsed.success) return { ok: false, error: "Unknown event." };
  return withViewer(async (userId) => {
    if (isVisitId(parsed.data)) await skipVisit(userId, parsed.data);
    else if (isHealthBlockId(parsed.data)) await skipHealthBlock(userId, parsed.data);
    else if (isMotionTripId(parsed.data)) await skipMotionTrip(userId, parsed.data);
    else await skipCalendarEvent(userId, parsed.data);
    revalidate();
    return { ok: true as const };
  }, "Could not skip that event.");
}

const Times = z.object({
  id: z.string().min(1).max(200),
  startedAtIso: z.string().datetime({ offset: true }),
  endedAtIso: z.string().datetime({ offset: true }),
});

/** "Different times": log one ended event with the times it really took. */
export async function confirmEventAtTimesAction(
  input: z.input<typeof Times>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = Times.safeParse(input);
  if (!parsed.success || isVisitId(parsed.data.id) || isHealthBlockId(parsed.data.id) || isMotionTripId(parsed.data.id)) return { ok: false, error: "Those times don't look right." };
  return withViewer(async (userId) => {
    await confirmCalendarEvent(userId, parsed.data.id, new Date(), {
      startedAt: new Date(parsed.data.startedAtIso),
      endedAt: new Date(parsed.data.endedAtIso),
    });
    revalidate();
    return { ok: true as const };
  }, "Could not log those times.");
}

const TaskId = z.string().min(1).max(100);

/** "Done": tracked work finished this task. Links the entries and completes it. */
export async function confirmTaskCloseAction(taskId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = TaskId.safeParse(taskId);
  if (!parsed.success) return { ok: false, error: "Unknown task." };
  return withViewer(async (userId) => {
    await confirmCloseout(userId, parsed.data);
    revalidate();
    revalidatePath("/app/do");
    return { ok: true as const };
  }, "Could not mark that done.");
}

/** "Not yet": keep the task open and stop asking today. */
export async function dismissTaskCloseAction(taskId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = TaskId.safeParse(taskId);
  if (!parsed.success) return { ok: false, error: "Unknown task." };
  return withViewer(async (userId) => {
    await dismissCloseout(userId, parsed.data);
    revalidatePath("/app");
    return { ok: true as const };
  }, "Could not hide that.");
}
