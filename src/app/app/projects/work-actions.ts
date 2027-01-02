"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TASK_AREAS } from "@/lib/task-areas";
import { setProjectArea } from "@/lib/services/work-hours";
import { resolveActiveUserId } from "@/lib/viewer-context";

const Input = z.object({ projectId: z.string().min(1).max(64), area: z.enum(TASK_AREAS) });

/** Put a project in an area (work tasks wait for working hours). */
export async function setProjectAreaAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That didn't look right." };
  try {
    const userId = await resolveActiveUserId();
    await setProjectArea(userId, parsed.data.projectId, parsed.data.area);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save that." };
  }
  revalidatePath("/app");
  revalidatePath("/app/do");
  revalidatePath(`/app/projects/${parsed.data.projectId}`);
  return { ok: true };
}
