"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { slotWindow, startOfDay } from "@/lib/day-plan";
import { localDayKey } from "@/lib/plan-baseline";
import { confirmPlan, savePlan } from "@/lib/services/day-plan";
import { copyDayPlan, undoDayDraft } from "@/lib/services/day-draft";
import { addBuiltDay, BUILD_DAYS_MAX, planDays, setAutoPlan } from "@/lib/day-builder-data";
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

const dayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const atNoon = (day: string) => new Date(`${day}T12:00:00`);

/** Is this one of the days the plan screen offers (today and the six after)? */
function plannable(day: string): boolean {
  const now = new Date();
  return day >= localDayKey(now) && day <= localDayKey(startOfDay(now, BUILD_DAYS_MAX));
}

const builtDaySchema = z.object({
  day: dayKeySchema,
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        startIso: z.string().datetime({ offset: true }),
        endIso: z.string().datetime({ offset: true }),
        taskId: z.string().min(1).max(100).optional(),
      }),
    )
    .min(1)
    .max(20),
  offered: z.array(z.string().max(300)).max(40),
  skipped: z.array(z.string().max(300)).max(40),
});

/** Add the blocks that were kept from a built day. */
export async function addBuiltDayAction(input: z.input<typeof builtDaySchema>) {
  const parsed = builtDaySchema.safeParse(input);
  if (!parsed.success || !plannable(parsed.data.day)) {
    return { ok: false as const, error: "Those times don't look right. Look again." };
  }
  const { day, rows, offered, skipped } = parsed.data;
  return withViewer(async (userId) => {
    const result = await addBuiltDay(
      userId,
      atNoon(day),
      rows.map((row) => ({
        title: row.title,
        startsAt: new Date(row.startIso),
        endsAt: new Date(row.endIso),
        taskId: row.taskId,
      })),
      { offered, skipped },
    );
    revalidatePlanPaths();
    revalidatePath("/app/do");
    return { ok: true as const, added: result.added };
  }, "Could not plan the day.");
}

/** Plan several unplanned days as they stand, each with its own Undo. */
export async function buildWeekAction(days: string[]) {
  const parsed = z.array(dayKeySchema).min(1).max(BUILD_DAYS_MAX).safeParse(days);
  if (!parsed.success || !parsed.data.every(plannable)) return { ok: false as const, error: "Unknown day." };
  return withViewer(async (userId) => {
    const wanted = new Set(parsed.data);
    const added = await planDays(userId, new Date(), { only: wanted });
    revalidatePlanPaths();
    revalidatePath("/app/do");
    if (added.length === 0) return { ok: false as const, error: "Those days are planned already." };
    return { ok: true as const, days: added.map((row) => row.day) };
  }, "Could not plan those days.");
}

/** Take a day's (or several days') planned blocks back off the calendar. */
export async function undoBuiltDaysAction(days: string[]) {
  const parsed = z.array(dayKeySchema).min(1).max(BUILD_DAYS_MAX).safeParse(days);
  if (!parsed.success) return { ok: false as const, error: "Unknown day." };
  return withViewer(async (userId) => {
    let kept = 0;
    for (const day of parsed.data) kept += (await undoDayDraft(userId, day)).kept;
    revalidatePlanPaths();
    revalidatePath("/app/do");
    return kept > 0
      ? { ok: false as const, error: `Undone, except ${kept} with time tracked on ${kept === 1 ? "it" : "them"}.` }
      : { ok: true as const };
  }, "Could not undo that.");
}

/** Let an unplanned tomorrow plan itself in the evening, or not. */
export async function setAutoPlanAction(on: boolean) {
  const parsed = z.boolean().safeParse(on);
  if (!parsed.success) return { ok: false as const, error: "Could not save that." };
  return withViewer(async (userId) => {
    await setAutoPlan(userId, parsed.data);
    revalidatePlanPaths();
    return { ok: true as const };
  }, "Could not save that.");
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
