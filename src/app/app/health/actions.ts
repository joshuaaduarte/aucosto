"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logWeight } from "@/lib/health-confirmations";
import { logDrink, logMeal, removeHealthLog } from "@/lib/meal-log";
import { MEAL_TEXT_MAX, mealTitle } from "@/lib/meals";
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

export type HealthLogResult = { ok: true; id: string; message: string } | { ok: false; error: string };

function refreshFood() {
  revalidatePath("/app/health");
  revalidatePath("/app/me");
  revalidatePath("/app");
}

const logId = z.string().regex(/^(meal|drink|event|entry):[\w-]{1,80}$/);
const mealSchema = z.object({
  /** An existing meal to change; left out for a new one. */
  id: logId.optional(),
  /** ISO moment worked out in the browser; left out = now. */
  at: z.string().datetime({ offset: true }).optional(),
  kind: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional(),
  text: z.string().max(MEAL_TEXT_MAX * 2).nullable(),
  protein: z.boolean().nullable(),
  plants: z.boolean().nullable(),
  out: z.boolean().nullable(),
});
export type MealActionInput = z.infer<typeof mealSchema>;

/** Log a meal, or save a change to one. */
export async function logMealAction(input: MealActionInput): Promise<HealthLogResult> {
  const parsed = mealSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That meal didn't make sense." };
  return withViewer(async (userId) => {
    const { at, ...rest } = parsed.data;
    const meal = await logMeal(userId, { ...rest, at: at ? new Date(at) : undefined });
    refreshFood();
    return { ok: true as const, id: meal.id, message: `Logged ${mealTitle(meal)}` };
  }, "Could not log that.");
}

export async function logDrinkAction(kind: "water" | "coffee"): Promise<HealthLogResult> {
  if (kind !== "water" && kind !== "coffee") return { ok: false, error: "Unknown drink." };
  return withViewer(async (userId) => {
    const drink = await logDrink(userId, kind);
    refreshFood();
    return { ok: true as const, id: drink.id, message: kind === "water" ? "Logged a glass of water" : "Logged a coffee" };
  }, "Could not log that.");
}

/** Take a meal or drink off the list. */
export async function removeHealthLogAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!logId.safeParse(id).success) return { ok: false, error: "Nothing to undo." };
  return withViewer(async (userId) => {
    await removeHealthLog(userId, id);
    refreshFood();
    return { ok: true as const };
  }, "Could not undo that.");
}
