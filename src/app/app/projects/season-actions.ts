"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setSeason, updateProject } from "@/lib/services/projects";
import { resolveActiveUserId } from "@/lib/viewer-context";

export type SeasonActionResult = { ok: true } | { ok: false; error: string };

function revalidateSeason() {
  revalidatePath("/app");
  revalidatePath("/app/projects");
  revalidatePath("/app/projects/season");
  revalidatePath("/app/review");
}

const SeasonInput = z.object({
  name: z.string().trim().min(1, "Give the season a name.").max(60),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date."),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date."),
});

export async function saveSeasonAction(input: unknown): Promise<SeasonActionResult> {
  const parsed = SeasonInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid season." };
  try {
    const userId = await resolveActiveUserId();
    await setSeason(userId, parsed.data);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the season." };
  }
  revalidateSeason();
  return { ok: true };
}

const CallInput = z.object({
  projectId: z.string().min(1).max(64),
  /** finish → done, keep → stays in Now, park → paused (+ look-again date), now → into Now. */
  call: z.enum(["finish", "park", "now", "ongoing", "shelf"]),
  lookAgain: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const CALL_STATUS = {
  finish: "done",
  park: "paused",
  now: "active",
  ongoing: "ongoing",
  shelf: "exploring",
} as const;

/** One season-end call on a project. Moving into Now respects the limit of three. */
export async function seasonCallAction(input: unknown): Promise<SeasonActionResult> {
  const parsed = CallInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid choice." };
  try {
    const userId = await resolveActiveUserId();
    const { projectId, call, lookAgain } = parsed.data;
    const updated = await updateProject(userId, projectId, {
      status: CALL_STATUS[call],
      ...(call === "park" ? { targetDate: lookAgain ? new Date(`${lookAgain}T12:00:00`) : null } : {}),
    });
    if (!updated) return { ok: false, error: "Project not found." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not update the project." };
  }
  revalidateSeason();
  return { ok: true };
}
