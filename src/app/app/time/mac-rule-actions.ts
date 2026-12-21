"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { setMacRule, stopMacRule } from "@/lib/services/mac-memory";

const ruleSchema = z.object({
  app: z.string().trim().min(1).max(80),
  part: z.enum(["morning", "afternoon", "evening"]),
  weekend: z.boolean(),
  label: z.string().trim().min(1).max(200),
  category: z.string().trim().max(80).nullable(),
});

type Result = { ok: true } | { ok: false; error: string };

/** "Always": this kind of Mac time logs itself from now on, once its day is over. */
export async function setMacRuleAction(input: z.input<typeof ruleSchema>): Promise<Result> {
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Could not save that." };
  return withViewer(async (userId) => {
    await setMacRule(userId, parsed.data);
    for (const path of ["/app", "/app/time"]) revalidatePath(path);
    return { ok: true as const };
  }, "Could not save that.");
}

export async function stopMacRuleAction(key: string): Promise<Result> {
  const parsed = z.string().min(1).max(200).safeParse(key);
  if (!parsed.success) return { ok: false, error: "Nothing to stop." };
  return withViewer(async (userId) => {
    await stopMacRule(userId, parsed.data);
    for (const path of ["/app", "/app/time"]) revalidatePath(path);
    return { ok: true as const };
  }, "Could not stop that.");
}
