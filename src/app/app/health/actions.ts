"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logWeight } from "@/lib/health-confirmations";
import { lbToKg } from "@/lib/health-trends";
import { withViewer } from "@/lib/server-action";

const weightSchema = z.coerce.number().min(50).max(800);

export type LogWeightState = { ok?: boolean; error?: string; at?: number };

/** "Log weight" on the Health page: pounds in, kilograms stored. */
export async function logWeightAction(_prev: LogWeightState, formData: FormData): Promise<LogWeightState> {
  const parsed = weightSchema.safeParse(String(formData.get("pounds") ?? "").replace(",", "."));
  if (!parsed.success) return { error: "Type your weight in pounds, like 209.4." };
  const result = await withViewer(async (userId) => {
    await logWeight(userId, lbToKg(parsed.data));
    return { ok: true as const };
  });
  if ("error" in result) return { error: result.error };
  revalidatePath("/app/health");
  revalidatePath("/app");
  return { ok: true, at: Date.now() };
}
