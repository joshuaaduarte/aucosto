"use server";

// The pause screen's two answers and the watched-app toggles. Owner only:
// phone app use is never a partner's. See src/lib/phone-nudges.ts.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewerContext } from "@/lib/viewer-context";
import { recordPauseAnswer, setPhoneWatchSettings } from "@/lib/services/phone";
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
