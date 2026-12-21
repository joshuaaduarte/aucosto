"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { slotWindow, startOfDay } from "@/lib/day-plan";
import { localDayKey } from "@/lib/plan-baseline";
import { confirmPlan, savePlan } from "@/lib/services/day-plan";
import { copyDayPlan, draftDayFromTemplate, undoDayDraft } from "@/lib/services/day-draft";
import { startEntry } from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";
import { withViewer } from "@/lib/server-action";

const blockSchema = z.object({
  title: z.string().trim().min(1).max(120),
  startHour: z.number().int().min(0).max(23),
  durationMinutes: z.number().int().min(5).max(12 * 60),
});

/** Which day the plan targets. Evening planning writes tomorrow; the morning
 *  confirm reads today. */
const targetSchema = z.enum(["today", "tomorrow"]);

function resolveDay(target: "today" | "tomorrow"): Date {
  return startOfDay(new Date(), target === "tomorrow" ? 1 : 0);
}

function revalidatePlanPaths() {
  revalidatePath("/app");
  revalidatePath("/app/plan");
  revalidatePath("/app/calendar");
}

export async function savePlanAction(formData: FormData) {
  return withViewer(async (userId) => {
    const target = targetSchema.parse(formData.get("target") ?? "tomorrow");

    // Rows arrive as parallel title/hour/duration fields, one per slot.
    const titles = formData.getAll("title").map(String);
    const hours = formData.getAll("startHour").map(String);
    const durations = formData.getAll("durationMinutes").map(String);

    const blocks = titles
      .map((title, index) => ({
        title,
        startHour: Number(hours[index]),
        durationMinutes: Number(durations[index]),
      }))
      .filter((row) => row.title.trim().length > 0)
      .map((row) => blockSchema.parse(row));

    if (blocks.length === 0) {
      return { ok: false as const, error: "Add at least one block." };
    }

    const day = resolveDay(target);
    const saved = await savePlan(
      userId,
      day,
      blocks.map((block) => ({
        title: block.title,
        ...slotWindow(block, day),
      })),
    );

    revalidatePlanPaths();
    return { ok: true as const, blocks: saved.length };
  }, "Could not save the plan.");
}

export async function confirmPlanAction() {
  return withViewer(async (userId) => {
    const confirmed = await confirmPlan(userId, resolveDay("today"));
    revalidatePlanPaths();
    return { ok: true as const, confirmed };
  }, "Could not confirm the plan.");
}

/** One-tap "start this block now" straight from the confirm screen — the
 *  whole point of the deep link is that the notification produces a recorded
 *  datum without a detour through the hub. */
export async function startPlannedBlockAction(formData: FormData) {
  return withViewer(async (userId) => {
    const title = z.string().trim().min(1).max(120).parse(formData.get("title"));
    const entry = await startEntry(userId, { label: title, category: null });
    // Tie the timer to its block so the block reads as worked and done
    // everywhere, and the live forecast knows the day is on track. The timer
    // matters more than the link, so a failed link never fails the start.
    const blockId = z.string().min(1).max(200).safeParse(formData.get("blockId"));
    if (blockId.success) {
      try {
        await setEntryCalendarLink(userId, entry.id, blockId.data);
      } catch (error) {
        console.error("[plan] could not link the timer to its block", error);
      }
    }
    revalidatePlanPaths();
    revalidatePath("/app/time");
    return { ok: true as const };
  }, "Could not start the timer.");
}

/** "Add my usual day": the learned template as tentative calendar blocks. */
export async function draftUsualDayAction(target: "today" | "tomorrow") {
  const parsed = targetSchema.safeParse(target);
  if (!parsed.success) return { ok: false as const, error: "Unknown day." };
  return withViewer(async (userId) => {
    const result = await draftDayFromTemplate(userId, resolveDay(parsed.data));
    revalidatePlanPaths();
    return { ok: true as const, added: result.created.length };
  }, "Could not draft the day.");
}

const copyDaySchema = z.object({
  target: targetSchema,
  sourceDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ids: z.array(z.string().min(1).max(200)).min(1).max(40),
});

/** "Copy a day you planned": the ticked blocks as tentative ones. */
export async function copyDayPlanAction(input: z.input<typeof copyDaySchema>) {
  const parsed = copyDaySchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Pick at least one block." };
  return withViewer(async (userId) => {
    const { target, sourceDay, ids } = parsed.data;
    const result = await copyDayPlan(userId, resolveDay(target), sourceDay, ids);
    revalidatePlanPaths();
    return { ok: true as const, added: result.created.length, leftOut: result.leftOut };
  }, "Could not copy the day.");
}

/** Undo the latest drafted or copied blocks on that day. */
export async function undoDayDraftAction(target: "today" | "tomorrow") {
  const parsed = targetSchema.safeParse(target);
  if (!parsed.success) return { ok: false as const, error: "Unknown day." };
  return withViewer(async (userId) => {
    const { removed, kept } = await undoDayDraft(userId, localDayKey(resolveDay(parsed.data)));
    revalidatePlanPaths();
    if (removed === 0) {
      return {
        ok: false as const,
        error: kept > 0 ? "Kept: you've already tracked time on those blocks." : "Those blocks are already gone.",
      };
    }
    return { ok: true as const };
  }, "Could not undo that.");
}
