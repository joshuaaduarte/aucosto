"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NEXT_TIME_MAX } from "@/lib/next-time";
import { setNextTimeNote } from "@/lib/services/next-time";
import { resolveActiveUserId } from "@/lib/viewer-context";

/** "Next time, start with…" for a project. Empty text clears it. */
export async function saveNextTimeAction(
  projectId: string,
  text: string,
): Promise<{ ok: true; before: string } | { ok: false; error: string }> {
  try {
    const id = z.string().min(1).max(64).parse(projectId);
    const line = z.string().max(NEXT_TIME_MAX).parse(text);
    const before = await setNextTimeNote(await resolveActiveUserId(), id, line);
    for (const path of ["/app", "/app/time", "/app/projects", `/app/projects/${id}`]) revalidatePath(path);
    return { ok: true, before };
  } catch (error) {
    console.error("[projects] next time save failed", error);
    return { ok: false, error: "That didn't save. Try again." };
  }
}
