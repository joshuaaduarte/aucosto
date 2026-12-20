"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setProjectWork } from "@/lib/services/work-hours";
import { resolveActiveUserId } from "@/lib/viewer-context";

const Input = z.object({ projectId: z.string().min(1).max(64), work: z.boolean() });

/** Mark a project as work (its tasks wait for working hours) or not. */
export async function setProjectWorkAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That didn't look right." };
  try {
    const userId = await resolveActiveUserId();
    await setProjectWork(userId, parsed.data.projectId, parsed.data.work);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save that." };
  }
  revalidatePath("/app");
  revalidatePath("/app/do");
  revalidatePath(`/app/projects/${parsed.data.projectId}`);
  return { ok: true };
}
