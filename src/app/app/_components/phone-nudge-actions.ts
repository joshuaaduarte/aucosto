"use server";

// The pause screen's two answers and the watched-app toggles. Owner only:
// phone app use is never a partner's. See src/lib/phone-nudges.ts.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewerContext } from "@/lib/viewer-context";
import { recordAppUse, recordPauseAnswer, setPhoneWatchSettings } from "@/lib/services/phone";
import { getDoItemSummary } from "@/lib/services/do";
import { startEntry } from "@/lib/services/time";
import type { PhoneWatchSettings } from "@/lib/phone-nudges";

type Result = { ok: true } | { ok: false; error: string };

async function ownerId(): Promise<string | null> {
  const context = await getViewerContext();
  if (!context || context.role === "partner") return null;
  return context.effectiveUserId;
}

const answerSchema = z.object({
  app: z.string().trim().min(1).max(60),
  choice: z.enum(["open", "skip"]),
});

export async function answerPauseAction(app: string, choice: "open" | "skip"): Promise<Result> {
  const userId = await ownerId();
  if (!userId) return { ok: false, error: "Not signed in." };
  const parsed = answerSchema.safeParse({ app, choice });
  if (!parsed.success) return { ok: false, error: "Unknown app." };
  try {
    await recordPauseAnswer(userId, parsed.data.app, parsed.data.choice);
    revalidatePath("/app");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't save that." };
  }
}

const watchSchema = z.object({
  nudge: z.array(z.string().trim().min(1).max(60)).max(20),
  pause: z.array(z.string().trim().min(1).max(60)).max(20),
});

export async function setPhoneWatchAction(settings: PhoneWatchSettings): Promise<Result> {
  const userId = await ownerId();
  if (!userId) return { ok: false, error: "Not signed in." };
  const parsed = watchSchema.safeParse(settings);
  if (!parsed.success) return { ok: false, error: "Couldn't read those apps." };
  try {
    await setPhoneWatchSettings(userId, parsed.data);
    revalidatePath("/app");
    revalidatePath("/app/time");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't save that." };
  }
}

/**
 * "Do 5 min instead": the pause's way out. Starts a timer on the task (which
 * stops whatever was running) and counts as not opening the app.
 */
export async function startPutOffTaskAction(app: string, taskId: string): Promise<Result> {
  const userId = await ownerId();
  if (!userId) return { ok: false, error: "Not signed in." };
  const parsed = answerSchema.safeParse({ app, choice: "skip" });
  if (!parsed.success || !taskId) return { ok: false, error: "Unknown task." };
  try {
    const task = await getDoItemSummary(userId, taskId);
    if (!task || task.status === "done") return { ok: false, error: "That task is gone." };
    await startEntry(userId, { label: task.title, doItemId: task.id, projectId: task.projectId });
    await recordPauseAnswer(userId, parsed.data.app, "skip", { taskId: task.id });
    revalidatePath("/app");
    revalidatePath("/app/do");
    revalidatePath("/app/time");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't start that." };
  }
}

/**
 * The pause is on screen, so the watched app is no longer in front. Ends its
 * session here in case iOS's "Is Closed" automation doesn't fire when Aucosto
 * takes over (an extra close is harmless: it only ends an open session).
 */
export async function leftAppForPauseAction(app: string): Promise<Result> {
  const userId = await ownerId();
  if (!userId) return { ok: false, error: "Not signed in." };
  const parsed = answerSchema.safeParse({ app, choice: "skip" });
  if (!parsed.success) return { ok: false, error: "Unknown app." };
  try {
    await recordAppUse(userId, { app: parsed.data.app, action: "closed" });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't save that." };
  }
}
