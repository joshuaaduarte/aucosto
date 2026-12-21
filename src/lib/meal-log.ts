// Meals, water and coffee: writes and reads. Event log only, composing the
// events and time services (no prisma here). Rules: src/lib/meals.ts.

import "server-only";
import { randomUUID } from "node:crypto";
import {
  cleanMealText,
  ENTRY_MEAL_PREFIX,
  guessMealTags,
  mealKindAt,
  mergeMeals,
  readDrinks,
  readMeals,
  type Drink,
  type DrinkKind,
  type EatingEntry,
  type Meal,
  type MealKind,
} from "@/lib/meals";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { listEntriesBetween } from "@/lib/services/time";

/** One meal: refId = the meal's id; meta { at, meal, text?, protein?, plants?, out? }. */
export const HEALTH_MEAL_LOGGED_EVENT = "health.meal_logged";
/** One glass or cup: refId = its id; meta { at, drink }. */
export const HEALTH_DRINK_LOGGED_EVENT = "health.drink_logged";
/** Takes a meal or drink off the list: refId = its id. */
export const HEALTH_LOG_REMOVED_EVENT = "health.log_removed";

/** The oldest a meal or drink can be logged for. */
export const MEAL_BACKFILL_DAYS = 14;

function checkTime(at: Date, now: Date) {
  if (Number.isNaN(at.getTime())) throw new Error("That time doesn't look right.");
  if (at.getTime() > now.getTime() + 5 * 60_000) throw new Error("That time hasn't happened yet.");
  if (at.getTime() < now.getTime() - MEAL_BACKFILL_DAYS * 86_400_000) {
    throw new Error(`Meals can be added up to ${MEAL_BACKFILL_DAYS} days back.`);
  }
}

export type MealInput = {
  /** Pass an existing meal's id to change it. */
  id?: string;
  at?: Date;
  kind?: MealKind;
  text?: string | null;
  protein?: boolean | null;
  plants?: boolean | null;
  out?: boolean | null;
};

/**
 * Log a meal, or change one. Tags left out are read from the words ("eggs" →
 * protein); with no words they stay unknown, so a bare "I just ate" never
 * counts as a meal without protein.
 */
export async function logMeal(userId: string, input: MealInput = {}, now: Date = new Date()): Promise<Meal> {
  const at = input.at ?? now;
  checkTime(at, now);
  const text = cleanMealText(input.text);
  const guess = text ? guessMealTags(text) : null;
  const meal: Meal = {
    id: input.id ?? `meal:${randomUUID()}`,
    at,
    kind: input.kind ?? mealKindAt(at),
    text,
    protein: input.protein ?? guess?.protein ?? null,
    plants: input.plants ?? guess?.plants ?? null,
    out: input.out ?? guess?.out ?? null,
    source: "logged",
  };
  await recordEvent({
    userId,
    tool: "health",
    type: HEALTH_MEAL_LOGGED_EVENT,
    refId: meal.id,
    meta: {
      at: at.toISOString(),
      meal: meal.kind,
      ...(text ? { text } : {}),
      ...(meal.protein !== null ? { protein: meal.protein } : {}),
      ...(meal.plants !== null ? { plants: meal.plants } : {}),
      ...(meal.out !== null ? { out: meal.out } : {}),
    },
  });
  return meal;
}

export async function logDrink(userId: string, kind: DrinkKind, at?: Date, now: Date = new Date()): Promise<Drink> {
  const when = at ?? now;
  checkTime(when, now);
  const drink: Drink = { id: `drink:${randomUUID()}`, at: when, kind };
  await recordEvent({
    userId,
    tool: "health",
    type: HEALTH_DRINK_LOGGED_EVENT,
    refId: drink.id,
    meta: { at: when.toISOString(), drink: kind },
  });
  return drink;
}

/** Take a meal or drink off the list. A time entry it came from is left alone. */
export async function removeHealthLog(userId: string, id: string): Promise<void> {
  if (!/^(meal|drink|event|entry):[\w-]{1,80}$/.test(id)) throw new Error("Nothing to remove.");
  await recordEvent({ userId, tool: "health", type: HEALTH_LOG_REMOVED_EVENT, refId: id });
}

export type FoodLog = { meals: Meal[]; drinks: Drink[] };

/**
 * Meals and drinks since `since`. A log is always written after the meal it
 * describes, so events older than `since` can't hold one. Pass `entries` when
 * the caller already read the time entries. Never throws.
 */
export async function loadFoodLog(
  userId: string,
  since: Date,
  now: Date = new Date(),
  given?: { entries: Promise<EatingEntry[]> },
): Promise<FoodLog> {
  try {
    const [mealEvents, drinkEvents, removed, entries] = await Promise.all([
      listEventsOfTypeSince(userId, HEALTH_MEAL_LOGGED_EVENT, since, { limit: 1500 }),
      listEventsOfTypeSince(userId, HEALTH_DRINK_LOGGED_EVENT, since, { limit: 2500 }),
      listEventsOfTypeSince(userId, HEALTH_LOG_REMOVED_EVENT, since, { limit: 1000 }),
      given?.entries ?? listEntriesBetween(userId, { from: since, to: now }),
    ]);
    const logged = readMeals(mealEvents, removed);
    const removedIds = new Set(
      removed.map((event) => event.refId).filter((id): id is string => Boolean(id?.startsWith(ENTRY_MEAL_PREFIX))),
    );
    const after = <T extends { at: Date }>(items: T[]) => items.filter((item) => item.at >= since);
    return {
      meals: after(mergeMeals({ logged, entries, removedIds })),
      drinks: after(readDrinks(drinkEvents, removed)),
    };
  } catch (error) {
    console.error("[meals] load failed", error);
    return { meals: [], drinks: [] };
  }
}
