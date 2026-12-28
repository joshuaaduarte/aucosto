"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  GOAL_LIMIT,
  GOAL_MAX_MINUTES,
  GOAL_NAME_MAX,
  GOAL_WORD_LIMIT,
  GOAL_WORD_MAX,
  BOOK_MINUTES,
} from "@/lib/life-budget";
import { createCalendarItem, deleteCalendarItem } from "@/lib/services/calendar";
import { IF_THEN_MAX, IF_THEN_TRIGGERS, type IfThenTrigger } from "@/lib/if-then";
import { answerIfThenPlan, saveGoalPlan, setCountedAs, setIfThenPlan } from "@/lib/services/goals";
import { requireViewerContext } from "@/lib/viewer-context";

export type GoalActionResult = { ok: true } | { ok: false; error: string };

async function ownerId(): Promise<string> {
  const context = await requireViewerContext();
  if (context.role !== "owner") throw new Error("Goals are the owner's.");
  return context.effectiveUserId;
}

function refresh() {
  revalidatePath("/app");
  revalidatePath("/app/goals");
  revalidatePath("/app/review");
}

function failed(error: unknown, fallback: string): { ok: false; error: string } {
  console.error("[goals] action failed", error);
  return { ok: false, error: error instanceof Error ? error.message : fallback };
}

const SaveInput = z.object({
  startsWeek: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  goals: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().trim().min(1, "Every goal needs a name.").max(GOAL_NAME_MAX),
        minutes: z.number().int().min(0).max(GOAL_MAX_MINUTES),
        words: z.array(z.string().max(GOAL_WORD_MAX)).max(GOAL_WORD_LIMIT),
      }),
    )
    .min(1, "Keep at least one goal.")
    .max(GOAL_LIMIT),
});

export async function saveGoals(input: unknown): Promise<GoalActionResult> {
  const parsed = SaveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the goals." };
  try {
    await saveGoalPlan(await ownerId(), parsed.data);
  } catch (error) {
    return failed(error, "Could not save the goals.");
  }
  refresh();
  return { ok: true };
}

const CountInput = z.object({ activityKey: z.string().min(1).max(200), goalId: z.string().min(1).max(64).nullable() });

/** From now on (and for past weeks), this activity counts toward `goalId`, or toward nothing. */
export async function countActivityAs(input: unknown): Promise<GoalActionResult> {
  const parsed = CountInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown activity." };
  try {
    await setCountedAs(await ownerId(), parsed.data.activityKey, parsed.data.goalId);
  } catch (error) {
    return failed(error, "Could not save that.");
  }
  refresh();
  return { ok: true };
}

const BookInput = z.object({ title: z.string().trim().min(1).max(200), startsAtIso: z.string().datetime() });

/** Put an hour for a goal on the calendar. */
export async function bookGoalHour(input: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const parsed = BookInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a time." };
  const startsAt = new Date(parsed.data.startsAtIso);
  try {
    const item = await createCalendarItem(await ownerId(), {
      title: parsed.data.title,
      startsAt,
      endsAt: new Date(startsAt.getTime() + BOOK_MINUTES * 60_000),
      kind: "block",
    });
    refresh();
    revalidatePath("/app/calendar");
    return { ok: true, id: item.id };
  } catch (error) {
    return failed(error, "Could not book it.");
  }
}

export async function undoGoalHour(id: unknown): Promise<GoalActionResult> {
  const parsed = z.string().min(1).max(64).safeParse(id);
  if (!parsed.success) return { ok: false, error: "Unknown block." };
  try {
    await deleteCalendarItem(await ownerId(), parsed.data);
  } catch (error) {
    return failed(error, "Could not undo it.");
  }
  refresh();
  revalidatePath("/app/calendar");
  return { ok: true };
}

const IfThenInput = z.object({
  goalId: z.string().min(1).max(64),
  trigger: z.enum(IF_THEN_TRIGGERS.map((trigger) => trigger.key) as [IfThenTrigger, ...IfThenTrigger[]]),
  then: z.string().trim().max(IF_THEN_MAX),
});

/** Your plan for the thing that gets in a goal's way. Empty text removes it. */
export async function saveIfThen(input: unknown): Promise<GoalActionResult> {
  const parsed = IfThenInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Keep it to one line, up to ${IF_THEN_MAX} letters.` };
  try {
    await setIfThenPlan(await ownerId(), parsed.data.goalId, parsed.data);
  } catch (error) {
    return failed(error, "Could not save that.");
  }
  refresh();
  return { ok: true };
}

const IfThenAnswer = z.object({
  goalId: z.string().min(1).max(64),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  did: z.boolean(),
  undone: z.boolean().optional(),
});

export async function answerIfThen(input: unknown): Promise<GoalActionResult> {
  const parsed = IfThenAnswer.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown plan." };
  try {
    await answerIfThenPlan(await ownerId(), parsed.data.goalId, parsed.data);
  } catch (error) {
    return failed(error, "Could not save that.");
  }
  refresh();
  return { ok: true };
}
