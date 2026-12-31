"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { STAGE_LIMIT, STAGE_NAME_MAX, stagesProblem } from "@/lib/project-timeline";
import { withViewer } from "@/lib/server-action";
import { setProjectTimeline } from "@/lib/services/project-timeline";

type Result = { ok: true } | { ok: false; error: string };

const Input = z.object({
  projectId: z.string().min(1).max(64),
  stages: z
    .array(z.object({ name: z.string().max(STAGE_NAME_MAX), start: z.string().max(10), end: z.string().max(10) }))
    .max(STAGE_LIMIT),
});

export async function setProjectTimelineAction(input: unknown): Promise<Result> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the names and dates." };
  const problem = stagesProblem(parsed.data.stages);
  if (problem) return { ok: false, error: problem };
  return withViewer<Result>(async (userId) => {
    await setProjectTimeline(userId, parsed.data.projectId, parsed.data.stages);
    revalidatePath("/app/projects");
    revalidatePath(`/app/projects/${parsed.data.projectId}`);
    return { ok: true };
  }, "Could not save the dates.");
}
