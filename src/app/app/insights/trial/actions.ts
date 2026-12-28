"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withViewer } from "@/lib/server-action";
import { closeTrial, listTrials, reopenTrial, startTrial } from "@/lib/services/trials";
import { TRIAL_DECISIONS, TRIAL_IDEA_MAX, TRIAL_MEASURES, trialStartDay, type TrialMeasure } from "@/lib/trials";
import { loadTrialResult } from "@/lib/trials-data";

export type TrialActionResult = { ok: true } | { ok: false; error: string };

const Id = z.string().min(1).max(64);
const Start = z.object({
  idea: z.string().trim().min(1).max(TRIAL_IDEA_MAX),
  measure: z.enum(TRIAL_MEASURES.map((measure) => measure.key) as [TrialMeasure, ...TrialMeasure[]]),
  projectId: Id.nullable(),
});
const Close = z.object({ id: Id, decision: z.enum(TRIAL_DECISIONS) });

function refresh() {
  revalidatePath("/app");
  revalidatePath("/app/insights");
  revalidatePath("/app/insights/trial");
}

export async function startTrialAction(input: unknown): Promise<TrialActionResult> {
  const parsed = Start.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write what you want to try." };
  return withViewer<TrialActionResult>(async (userId) => {
    await startTrial(userId, { ...parsed.data, startOn: trialStartDay(parsed.data.measure, new Date()) });
    refresh();
    return { ok: true };
  }, "Could not start that.");
}

export async function closeTrialAction(input: unknown): Promise<TrialActionResult> {
  const parsed = Close.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown trial." };
  const { id, decision } = parsed.data;
  return withViewer<TrialActionResult>(async (userId) => {
    const trial = (await listTrials(userId)).find((row) => row.id === id);
    // Keep what the numbers said; stopped early, they say nothing.
    const result = trial && decision !== "stopped" ? await loadTrialResult(userId, trial, new Date()) : null;
    await closeTrial(userId, id, decision, result?.line ?? null);
    refresh();
    return { ok: true };
  }, "Could not save that.");
}

export async function reopenTrialAction(id: unknown): Promise<TrialActionResult> {
  const parsed = Id.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Unknown trial." };
  return withViewer<TrialActionResult>(async (userId) => {
    await reopenTrial(userId, parsed.data);
    refresh();
    return { ok: true };
  }, "Could not undo that.");
}
