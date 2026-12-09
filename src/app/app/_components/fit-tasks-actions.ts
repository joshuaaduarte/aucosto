"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { addTaskFitBlocks, undoTaskFit } from "@/lib/services/task-fit";

const addSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  blocks: z
    .array(
      z.object({
        taskId: z.string().min(1).max(100),
        startIso: z.string().datetime({ offset: true }),
        endIso: z.string().datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(6),
});

function revalidateDay() {
  for (const path of ["/app", "/app/calendar", "/app/do"]) revalidatePath(path);
}

/** Add the proposed Today-task blocks the person kept. */
export async function addFitBlocksAction(
  input: z.input<typeof addSchema>,
): Promise<{ ok: true; batchId: string; added: number } | { ok: false; error: string }> {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Those times don't look right." };
  return withViewer(async (userId) => {
    const [y, m, d] = parsed.data.day.split("-").map(Number);
    const result = await addTaskFitBlocks(
      userId,
      new Date(y!, m! - 1, d!, 12),
      parsed.data.blocks.map((block) => ({
        taskId: block.taskId,
        startsAt: new Date(block.startIso),
        endsAt: new Date(block.endIso),
      })),
    );
    revalidateDay();
    return { ok: true as const, batchId: result.batchId, added: result.created.length };
  }, "Could not add those.");
}

/** Take back the blocks one add created. */
export async function undoFitBlocksAction(
  batchId: string,
): Promise<{ ok: true; removed: number; kept: number } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(100).safeParse(batchId);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    const result = await undoTaskFit(userId, parsed.data);
    revalidateDay();
    return { ok: true as const, ...result };
  }, "Could not undo that.");
}
