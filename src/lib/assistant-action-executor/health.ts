// Assistant action executor — meals, drinks and weight the person told an
// agent about ("had eggs at 8", "second coffee", "weighed 209.4"). Same writes
// as the Health page. Rules: src/lib/meals.ts.

import "server-only";
import { logWeight } from "@/lib/health-confirmations";
import { lbToKg, localDayKey } from "@/lib/health-trends";
import { logDrink, logMeal, MEAL_BACKFILL_DAYS } from "@/lib/meal-log";
import { cleanMealText, isMealKind, mealKindAt, mealTitle } from "@/lib/meals";
import { LogDrinkInput, LogMealInput, LogWeightInput } from "./schemas";
import { err, fmtClock, parseLocalDateTimeStrict, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

/** The moment meant by an optional date + time, or an error to hand back. */
function momentOf(input: { date?: string; time?: string }): { ok: true; at: Date } | { ok: false; error: string } {
  const now = new Date();
  if (!input.time) return { ok: true, at: now };
  const parsed = parseLocalDateTimeStrict(input.date ?? localDayKey(now), input.time);
  if (!parsed.ok) return parsed;
  if (parsed.date.getTime() > now.getTime() + 5 * 60_000) return { ok: false, error: "That time is in the future" };
  if (parsed.date.getTime() < now.getTime() - MEAL_BACKFILL_DAYS * 86_400_000) {
    return { ok: false, error: `Only the last ${MEAL_BACKFILL_DAYS} days can be filled in` };
  }
  return { ok: true, at: parsed.date };
}

const dayAndClock = (at: Date) =>
  `${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${fmtClock(at)}`;

export async function previewLogMeal(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogMealInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const moment = momentOf(parsed.data);
  if (!moment.ok) return err(moment.error);
  const kind = parsed.data.meal ?? mealKindAt(moment.at);
  const text = cleanMealText(parsed.data.text);
  return {
    ok: true,
    previewText: `${parsed.data.id ? "Change" : "Log"} ${mealTitle({ kind, text })} (${dayAndClock(moment.at)})`,
    normalizedInput: { ...parsed.data, text, meal: kind, atIso: moment.at.toISOString() },
    warnings: [],
  };
}

export async function executeLogMeal(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const flag = (value: unknown) => (typeof value === "boolean" ? value : null);
  const meal = await logMeal(userId, {
    id: typeof n.id === "string" ? n.id : undefined,
    at: new Date(String(n.atIso)),
    kind: isMealKind(n.meal) ? n.meal : undefined,
    text: typeof n.text === "string" ? n.text : null,
    protein: flag(n.protein),
    plants: flag(n.vegOrFruit),
    out: flag(n.ateOut),
  });
  return {
    ok: true,
    // Changing a meal isn't undone by removing it, so it carries no record id.
    recordId: typeof n.id === "string" ? null : meal.id,
    recordType: "Meal",
    summary: `${typeof n.id === "string" ? "Changed" : "Logged"} ${mealTitle(meal)} (${dayAndClock(meal.at)})`,
    details: { mealId: meal.id },
  };
}

export async function previewLogDrink(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogDrinkInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const moment = momentOf(parsed.data);
  if (!moment.ok) return err(moment.error);
  return {
    ok: true,
    previewText: `Log a ${parsed.data.drink === "water" ? "glass of water" : "coffee"} (${dayAndClock(moment.at)})`,
    normalizedInput: { ...parsed.data, atIso: moment.at.toISOString() },
    warnings: [],
  };
}

export async function executeLogDrink(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const kind = n.drink === "water" ? "water" : "coffee";
  const drink = await logDrink(userId, kind, new Date(String(n.atIso)));
  return {
    ok: true,
    recordId: drink.id,
    recordType: "Drink",
    summary: `Logged a ${kind === "water" ? "glass of water" : "coffee"} (${dayAndClock(drink.at)})`,
  };
}

export async function previewLogWeight(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogWeightInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  return { ok: true, previewText: `Log weight: ${parsed.data.pounds} lb`, normalizedInput: parsed.data, warnings: [] };
}

export async function executeLogWeight(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const pounds = Number(n.pounds);
  await logWeight(userId, lbToKg(pounds));
  return { ok: true, recordId: null, recordType: "Weight", summary: `Logged weight: ${pounds} lb` };
}
