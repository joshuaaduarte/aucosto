"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createDoItem, listDoItems, updateDoItem } from "@/lib/services/do";
import { listHabits, logHabitProgress } from "@/lib/services/habits";
import { createCalendarItem } from "@/lib/services/calendar";
import { updateProjectPlan } from "@/lib/services/project-planning";
import { listBoardProjects } from "@/lib/services/projects";
import { recordSavedReview, setShipped } from "@/lib/services/review";
import { requireViewerContext } from "@/lib/viewer-context";
import {
  PRIORITY_LIMIT,
  REVIEW_NOTE_LIMIT,
  REVIEW_SHIP_LIMIT,
  cleanPriorityIds,
  findWeeklyReviewHabit,
  reviewWeekFor,
  weekKey,
} from "@/lib/weekly-review";

const SaveReviewInput = z.object({
  priorityIds: z.array(z.string().min(1).max(64)).max(PRIORITY_LIMIT),
  newTitles: z.array(z.string().trim().min(1).max(200)).max(PRIORITY_LIMIT),
  note: z.string().max(REVIEW_NOTE_LIMIT).optional(),
  ship: z.string().max(REVIEW_SHIP_LIMIT).optional(),
});

export type SaveReviewResult =
  | { ok: true; priorityCount: number; habitLogged: boolean }
  | { ok: false; error: string };

/**
 * Save the weekly review: the picked tasks move to the Do List's Today lane
 * (new titles become tasks there), the "Weekly review" habit is ticked if
 * there is one and it is not done yet, and the review itself is recorded.
 */
export async function saveWeeklyReview(input: unknown): Promise<SaveReviewResult> {
  const parsed = SaveReviewInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick up to three priorities." };

  try {
    const context = await requireViewerContext();
    if (context.role !== "owner") return { ok: false, error: "The weekly review is the owner's." };
    const userId = context.effectiveUserId;
    const now = new Date();
    const week = reviewWeekFor(now);

    const openTasks = await listDoItems(userId, { includeDone: false });
    const openIds = new Set(openTasks.map((task) => task.id));
    const pickedIds = cleanPriorityIds(parsed.data.priorityIds, openIds);
    const room = PRIORITY_LIMIT - pickedIds.length;
    const newTitles = [...new Set(parsed.data.newTitles)].slice(0, Math.max(0, room));

    const priorities: Array<{ id: string; title: string }> = [];
    for (const id of pickedIds) {
      const task = openTasks.find((item) => item.id === id)!;
      if (task.lane !== "today") await updateDoItem(userId, id, { lane: "today" });
      priorities.push({ id, title: task.title });
    }
    for (const title of newTitles) {
      const task = await createDoItem(userId, { title, lane: "today" });
      priorities.push({ id: task.id, title: task.title });
    }

    let habitLogged = false;
    const habit = findWeeklyReviewHabit(await listHabits(userId));
    if (habit) {
      const done = habit.cadence === "weekly" ? habit.completedThisWeek : habit.completedToday;
      if (!done) {
        await logHabitProgress(userId, habit.id, { quantity: habit.targetCount });
        habitLogged = true;
      }
    }

    await recordSavedReview(userId, {
      reviewedWeek: weekKey(week.start),
      forWeek: weekKey(week.end),
      priorities,
      note: parsed.data.note?.trim() || null,
      ship: parsed.data.ship?.trim() || null,
    });

    revalidatePath("/app");
    revalidatePath("/app/review");
    revalidatePath("/app/do");
    if (habitLogged) revalidatePath("/app/habits");
    return { ok: true, priorityCount: priorities.length, habitLogged };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not save the review.",
    };
  }
}

// ── Projects step ──────────────────────────────────────────────────────────

const NextStepInput = z.object({
  projectId: z.string().min(1).max(64),
  title: z.string().trim().min(1, "Write the next step").max(200),
});

export type ProjectStepResult = { ok: true } | { ok: false; error: string };

/**
 * A new next step for a project in Now: it becomes a Do List task in Next,
 * linked to the project, and the project's stored next step.
 */
export async function setProjectNextStep(input: unknown): Promise<ProjectStepResult> {
  const parsed = NextStepInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid step." };
  try {
    const context = await requireViewerContext();
    if (context.role !== "owner") return { ok: false, error: "The weekly review is the owner's." };
    const userId = context.effectiveUserId;
    const project = (await listBoardProjects(userId)).find((p) => p.id === parsed.data.projectId);
    if (!project) return { ok: false, error: "Project not found." };
    await createDoItem(userId, { title: parsed.data.title, lane: "next", projectId: project.id });
    await updateProjectPlan(userId, project.id, { nextAction: parsed.data.title });
  } catch (error) {
    console.error("[review] set next step failed", error);
    return { ok: false, error: "Could not save the next step." };
  }
  revalidatePath("/app/review");
  revalidatePath("/app/projects");
  revalidatePath("/app/do");
  return { ok: true };
}

const SlotInput = z.object({
  projectId: z.string().min(1).max(64),
  startsAtIso: z.string().min(1),
  endsAtIso: z.string().min(1),
});

/** Book a home slot: a calendar block tied to the project (time in it counts toward it). */
export async function bookProjectSlot(input: unknown): Promise<ProjectStepResult> {
  const parsed = SlotInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a day and times." };
  const startsAt = new Date(parsed.data.startsAtIso);
  const endsAt = new Date(parsed.data.endsAtIso);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    return { ok: false, error: "The slot needs an end after its start." };
  }
  try {
    const context = await requireViewerContext();
    if (context.role !== "owner") return { ok: false, error: "The weekly review is the owner's." };
    const userId = context.effectiveUserId;
    const project = (await listBoardProjects(userId)).find((p) => p.id === parsed.data.projectId);
    if (!project) return { ok: false, error: "Project not found." };
    await createCalendarItem(userId, {
      title: project.name,
      startsAt,
      endsAt,
      notes: project.nextAction ? `Next step: ${project.nextAction}` : null,
      kind: "block",
      sourceTool: "project",
      sourceRefId: project.id,
    });
  } catch (error) {
    console.error("[review] book slot failed", error);
    return { ok: false, error: error instanceof Error ? error.message : "Could not book the slot." };
  }
  revalidatePath("/app/review");
  revalidatePath("/app/calendar");
  revalidatePath("/app");
  return { ok: true };
}

// ── Share one thing ────────────────────────────────────────────────────────

const ShippedInput = z.object({
  forWeek: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shipped: z.boolean(),
});

/** Tick (or untick) the week's "share one thing" from Today. */
export async function markShippedAction(input: unknown): Promise<ProjectStepResult> {
  const parsed = ShippedInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown week." };
  try {
    const context = await requireViewerContext();
    if (context.role !== "owner") return { ok: false, error: "The weekly review is the owner's." };
    await setShipped(context.effectiveUserId, parsed.data.forWeek, parsed.data.shipped);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't save that." };
  }
  revalidatePath("/app");
  revalidatePath("/app/review");
  return { ok: true };
}
