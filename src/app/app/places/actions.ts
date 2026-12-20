"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireViewerContext } from "@/lib/viewer-context";
import { removePlace, savePlace } from "@/lib/services/places";
import type { SavedPlaceRecord } from "@/lib/places-sync";

type Result = { ok: true; place?: SavedPlaceRecord } | { ok: false; error: string };

async function ownerUserId(): Promise<string> {
  const context = await requireViewerContext();
  if (context.role !== "owner") throw new Error("Places are only for the owner.");
  return context.effectiveUserId;
}

const saveSchema = z.object({
  id: z.string().trim().max(64).nullish(),
  name: z.string().trim().min(1, "Give the place a name first.").max(60),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radius: z.number().min(1).max(5000),
  startsLabel: z.string().trim().max(120).nullish(),
  address: z.string().trim().max(200).nullish(),
  notes: z.string().trim().max(1000).nullish(),
  watch: z.boolean().optional(),
});

export async function savePlaceAction(input: z.input<typeof saveSchema>): Promise<Result> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the place." };
  try {
    const place = await savePlace(await ownerUserId(), parsed.data);
    revalidatePath("/app/places");
    return { ok: true, place };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't save that place." };
  }
}

export async function removePlaceAction(id: string): Promise<Result> {
  try {
    await removePlace(await ownerUserId(), z.string().min(1).max(64).parse(id));
    revalidatePath("/app/places");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't remove that place." };
  }
}
