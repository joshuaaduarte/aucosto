"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OWN_LINE_MAX, OWN_LINE_TOOL } from "@/lib/own-lines";
import { withViewer } from "@/lib/server-action";
import { createInsight, deleteInsightsForSource } from "@/lib/services/captured-insights";

export type OwnLineResult = { ok: true } | { ok: false; error: string };

const Add = z.object({ text: z.string().trim().min(1).max(OWN_LINE_MAX), occurredAt: z.iso.datetime().optional() });

/** `occurredAt` brings a removed line back with its own date. */
export async function addOwnLineAction(input: unknown): Promise<OwnLineResult> {
  const parsed = Add.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Keep it to one line, up to ${OWN_LINE_MAX} letters.` };
  return withViewer<OwnLineResult>(async (userId) => {
    await createInsight({
      userId,
      sourceTool: OWN_LINE_TOOL,
      sourceRecordId: randomUUID(),
      sourceField: null,
      occurredAt: parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : new Date(),
      text: parsed.data.text,
    });
    revalidatePath("/app/insights");
    return { ok: true };
  }, "Could not save that.");
}

export async function removeOwnLineAction(sourceRecordId: unknown): Promise<OwnLineResult> {
  const parsed = z.string().min(1).max(64).safeParse(sourceRecordId);
  if (!parsed.success) return { ok: false, error: "Unknown line." };
  return withViewer<OwnLineResult>(async (userId) => {
    await deleteInsightsForSource(userId, OWN_LINE_TOOL, parsed.data, null);
    revalidatePath("/app/insights");
    return { ok: true };
  }, "Could not remove that.");
}
