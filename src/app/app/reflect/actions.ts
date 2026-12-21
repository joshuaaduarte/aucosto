"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dayKey } from "@/lib/reflect";
import {
  buildReflectionSnapshot,
  getReflection,
  upsertReflection,
} from "@/lib/services/reflect";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { processMentions } from "@/lib/mention-processor";

const rating = z.coerce.number().int().min(1).max(5);

const reflectionSchema = z.object({
  mood: rating,
  energyLevel: rating,
  productivityRating: rating,
  dayRating: rating,
  wentWell: z.string().trim().max(2000).optional(),
  carryForward: z.string().trim().max(2000).optional(),
  freeNotes: z.string().trim().max(4000).optional(),
  dateKey: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export type ReflectionFormState =
  | { error?: string }
  | { ok: true }
  | undefined;

export async function saveReflectionAction(
  _prev: ReflectionFormState,
  formData: FormData,
): Promise<ReflectionFormState> {
  let userId: string;
  try {
    userId = await resolveActiveUserId();
  } catch {
    return { error: "Not signed in." };
  }

  // Only mood is required; a scale left blank follows the mood.
  const mood = formData.get("mood");
  const orMood = (value: FormDataEntryValue | null) => (value === null || value === "" ? mood : value);
  const parsed = reflectionSchema.safeParse({
    mood,
    energyLevel: orMood(formData.get("energyLevel")),
    productivityRating: orMood(formData.get("productivityRating")),
    dayRating: orMood(formData.get("dayRating")),
    wentWell: (formData.get("wentWell") as string) || undefined,
    carryForward: (formData.get("carryForward") as string) || undefined,
    freeNotes: (formData.get("freeNotes") as string) || undefined,
    dateKey: (formData.get("dateKey") as string) || undefined,
  });
  if (!parsed.success) {
    return { error: "Pick a mood before saving." };
  }

  try {
    const now = new Date();
    const todayKey = dayKey(now);
    // Reflect on the submitted day, never ahead of today; default to today.
    const targetKey =
      parsed.data.dateKey && parsed.data.dateKey <= todayKey
        ? parsed.data.dateKey
        : todayKey;
    const isToday = targetKey === todayKey;
    // Snapshot "as of" the day reflected on: now for today (the day so far),
    // end-of-day for a past day. Parsed without a Z → LA local (server pinned).
    const snapshotAt = isToday ? now : new Date(`${targetKey}T23:59:59`);
    // Context snapshot is captured at save time: tracked minutes, entry
    // notes, tasks completed, habit progress — a freeze-frame of the day.
    const contextSnapshot = await buildReflectionSnapshot(userId, snapshotAt);
    await upsertReflection(userId, {
      dateKey: targetKey,
      mood: parsed.data.mood,
      energyLevel: parsed.data.energyLevel,
      productivityRating: parsed.data.productivityRating,
      dayRating: parsed.data.dayRating,
      wentWell: parsed.data.wentWell ?? null,
      carryForward: parsed.data.carryForward ?? null,
      freeNotes: parsed.data.freeNotes ?? null,
      contextSnapshot,
    });

    // Process @mentions in all free-text fields (side-effect, never blocks save)
    const combinedText = [parsed.data.wentWell, parsed.data.carryForward, parsed.data.freeNotes]
      .filter(Boolean)
      .join("\n\n");
    if (combinedText) {
      try {
        await processMentions(
          userId,
          combinedText,
          "reflection",
          targetKey,
          "note",
          "Mentioned in daily reflection",
          snapshotAt,
        );
      } catch (e) {
        console.error("[reflect] mention processing failed", e);
      }
    }
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "Could not save reflection.",
    };
  }

  revalidatePath("/app");
  revalidatePath("/app/reflect");
  revalidatePath("/app/reflect/history");
  return { ok: true };
}

/**
 * Quick mood from the hub: today in the evening check-in, or yesterday from
 * its "For you" row (any other day goes through the form). Other ratings
 * keep what the day already has, else follow the mood; notes stay as they
 * are (an agent's morning note survives). The full form can refine it.
 */
export async function quickMoodAction(
  mood: number,
  forDateKey?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = rating.safeParse(mood);
  if (!parsed.success) return { ok: false, error: "Pick a mood from 1 to 5." };
  let userId: string;
  try {
    userId = await resolveActiveUserId();
  } catch {
    return { ok: false, error: "Not signed in." };
  }
  try {
    const now = new Date();
    const todayKey = dayKey(now);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const targetKey = forDateKey ?? todayKey;
    if (targetKey !== todayKey && targetKey !== dayKey(yesterday)) {
      return { ok: false, error: "That day has passed. Open Reflect to rate it." };
    }
    const snapshotAt = targetKey === todayKey ? now : new Date(`${targetKey}T23:59:59`);
    const [existing, contextSnapshot] = await Promise.all([
      getReflection(userId, targetKey),
      buildReflectionSnapshot(userId, snapshotAt),
    ]);
    await upsertReflection(userId, {
      dateKey: targetKey,
      mood: parsed.data,
      energyLevel: existing?.energyLevel ?? parsed.data,
      productivityRating: existing?.productivityRating ?? parsed.data,
      dayRating: existing?.dayRating ?? parsed.data,
      wentWell: existing?.wentWell ?? null,
      carryForward: existing?.carryForward ?? null,
      freeNotes: existing?.freeNotes ?? null,
      contextSnapshot,
    });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save." };
  }
  revalidatePath("/app");
  revalidatePath("/app/reflect");
  revalidatePath("/app/reflect/history");
  revalidatePath("/app/insights");
  return { ok: true };
}
