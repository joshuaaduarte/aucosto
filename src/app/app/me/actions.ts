"use server";

// Mini Josh's one-tap fixes. Each delegates to its tool's service.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logMeal } from "@/lib/meal-log";
import { isTeethHabitTitle, TEETH_HABIT_TITLE } from "@/lib/mini-me";
import { loadMiniEarning } from "@/lib/mini-me-data";
import { isBuildKey, revealOf } from "@/lib/mini-me-earning";
import { FIT_OF_ITEM, isShopItemKey } from "@/lib/mini-me-focus";
import { DECOR_ITEMS, layoutProblem, type Layout } from "@/lib/mini-me-scenes";
import {
  recordMiniBuildPick,
  recordMiniFitPick,
  recordMiniLayout,
  recordMiniOpened,
  recordMiniPurchase,
  recordMiniStartMode,
} from "@/lib/services/mini-me";
import { withViewer } from "@/lib/server-action";
import { createHabit, listHabits, logHabitProgress } from "@/lib/services/habits";
import { startEntry } from "@/lib/services/time";
import { setEntryCalendarLink } from "@/lib/services/time-calendar";

export type MiniMeActionResult = { ok: true; note: string } | { ok: false; error: string };

const Action = z.enum(["log_meal", "brushed", "add_teeth_habit", "start_walk", "start_focus"]);

function refresh() {
  revalidatePath("/app");
  revalidatePath("/app/me");
  revalidatePath("/app/habits");
  revalidatePath("/app/time");
}

export async function miniMeFixAction(action: string): Promise<MiniMeActionResult> {
  const parsed = Action.safeParse(action);
  if (!parsed.success) return { ok: false, error: "Unknown action." };
  return withViewer(async (userId) => {
    switch (parsed.data) {
      case "log_meal":
        await logMeal(userId);
        refresh();
        revalidatePath("/app/health");
        return { ok: true as const, note: "Meal logged." };
      case "add_teeth_habit":
      case "brushed": {
        const habits = await listHabits(userId);
        let habit = habits.find((h) => !h.archivedAt && isTeethHabitTitle(h.title)) ?? null;
        if (!habit) {
          const created = await createHabit(userId, {
            title: TEETH_HABIT_TITLE,
            bucket: "health",
            cadence: "daily",
            dayPart: "anytime",
            targetCount: 1,
          });
          habit = created;
          if (parsed.data === "add_teeth_habit") {
            refresh();
            return { ok: true as const, note: "Added. Tap Brushed each morning." };
          }
        }
        if (parsed.data === "add_teeth_habit") {
          refresh();
          return { ok: true as const, note: "You already have it." };
        }
        await logHabitProgress(userId, habit.id, { quantity: 1 });
        refresh();
        return { ok: true as const, note: "Brushed." };
      }
      case "start_walk":
        await startEntry(userId, { label: "Walk", category: "exercise" });
        refresh();
        return { ok: true as const, note: "Walk timer started." };
      case "start_focus":
        await startEntry(userId, { label: "Focus", category: "work" });
        refresh();
        return { ok: true as const, note: "Focus timer started." };
    }
  }, "Could not do that.");
}

const Join = z.object({ label: z.string().trim().min(1).max(120), category: z.string().trim().max(60).nullable(), itemId: z.string().min(1).max(200) });

/** Join him on the block he started without you: its timer, tied to the block so it reads as worked. */
export async function joinMiniMeAction(input: unknown): Promise<MiniMeActionResult> {
  const parsed = Join.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That block isn't there any more." };
  return withViewer(async (userId) => {
    const { label, category, itemId } = parsed.data;
    const entry = await startEntry(userId, { label, category });
    // The timer matters more than the link, so a failed link never fails the start.
    try {
      await setEntryCalendarLink(userId, entry.id, itemId);
    } catch (error) {
      console.error("[mini-me] could not link the timer to its block", error);
    }
    refresh();
    revalidatePath("/app/calendar");
    return { ok: true as const, note: `${label} started. He's glad you're here.` };
  }, "Could not start the timer.");
}

/** Buy a room item or clothes with parts. Checked against what he has. */
export async function buyMiniItemAction(item: string): Promise<MiniMeActionResult> {
  if (!isShopItemKey(item)) return { ok: false, error: "Unknown item." };
  return withViewer(async (userId) => {
    const { focus } = await loadMiniEarning({ userId, financeUserId: null, financeVisible: false });
    const entry = focus.shop.find((s) => s.key === item);
    if (!entry) return { ok: false as const, error: "Unknown item." };
    if (entry.owned) return { ok: false as const, error: "He already has it." };
    if (focus.parts < entry.cost) {
      return { ok: false as const, error: `Needs ${entry.cost - focus.parts} more parts.` };
    }
    await recordMiniPurchase(userId, entry.key, entry.cost);
    refresh();
    const note =
      entry.kind === "fit"
        ? `${entry.name} is in his closet. Tap Wear to put it on.`
        : entry.kind === "outfit"
          ? `He's wearing the ${entry.name.toLowerCase()}.`
          : `${entry.name} is in his place.`;
    return { ok: true as const, note };
  }, "Could not buy that.");
}

/** Open something he earned: checked, then kept for good with what it took. */
export async function openMiniRewardAction(key: string): Promise<MiniMeActionResult> {
  if (typeof key !== "string" || key.length === 0 || key.length > 40) return { ok: false, error: "Nothing to open." };
  return withViewer(async (userId) => {
    const { earning } = await loadMiniEarning({ userId, financeUserId: null, financeVisible: false });
    const reward = earning.ready.find((r) => r.key === key);
    if (!reward) return { ok: false as const, error: "That isn't ready yet." };
    await recordMiniOpened(userId, reward);
    refresh();
    return { ok: true as const, note: `${revealOf(reward).name} is his now.` };
  }, "Could not open that.");
}

/** Pick what he builds next. One at a time: the one he's on has to be finished and opened first. */
export async function pickMiniBuildAction(key: string): Promise<MiniMeActionResult> {
  if (!isBuildKey(key)) return { ok: false, error: "Unknown build." };
  return withViewer(async (userId) => {
    const { earning } = await loadMiniEarning({ userId, financeUserId: null, financeVisible: false });
    const build = earning.builds.find((b) => b.key === key);
    if (!build || build.state === "locked") return { ok: false as const, error: build?.lockedBy ?? "Unknown build." };
    if (build.state === "built") return { ok: false as const, error: "He already built that." };
    if (earning.build) return { ok: false as const, error: `He's still on ${earning.build.name}.` };
    await recordMiniBuildPick(userId, build.key, earning.nextBuildBase);
    refresh();
    return { ok: true as const, note: `He's started on ${build.name}.` };
  }, "Could not start that.");
}

/** Bring back the room from before the fresh start, or go back to the fresh one. Nothing earned is touched. */
export async function setMiniStartAction(mode: string): Promise<MiniMeActionResult> {
  if (mode !== "fresh" && mode !== "before") return { ok: false, error: "Unknown choice." };
  return withViewer(async (userId) => {
    await recordMiniStartMode(userId, mode);
    refresh();
    return { ok: true as const, note: mode === "before" ? "His old room is back." : "Fresh start is back on." };
  }, "Could not change that.");
}

/** Pick what he wears day to day: "everyday" or a fit he owns. */
export async function wearMiniFitAction(fit: string): Promise<MiniMeActionResult> {
  if (!["everyday", ...Object.values(FIT_OF_ITEM)].includes(fit)) return { ok: false, error: "Unknown fit." };
  return withViewer(async (userId) => {
    if (fit !== "everyday") {
      const { focus } = await loadMiniEarning({ userId, financeUserId: null, financeVisible: false });
      const item = Object.entries(FIT_OF_ITEM).find(([, name]) => name === fit)?.[0];
      if (!item || !focus.owned.includes(item as never)) return { ok: false as const, error: "He doesn't have that yet." };
    }
    await recordMiniFitPick(userId, fit);
    refresh();
    return { ok: true as const, note: fit === "everyday" ? "Back in his usual jacket." : "Changed." };
  }, "Could not change his clothes.");
}

const LayoutInput = z.partialRecord(z.enum(DECOR_ITEMS.map((i) => i.name) as [string, ...string[]]), z.tuple([z.number().finite(), z.number().finite()]));

/** Save where the movable pieces of his room stand. Refused if anything would overlap or block his way. */
export async function saveMiniLayoutAction(layout: unknown): Promise<MiniMeActionResult> {
  const parsed = LayoutInput.safeParse(layout);
  if (!parsed.success) return { ok: false, error: "That arrangement didn't make sense." };
  const next: Layout = {};
  for (const [name, at] of Object.entries(parsed.data)) if (at) next[name] = at;
  const problem = layoutProblem(next);
  if (problem) return { ok: false, error: problem };
  return withViewer(async (userId) => {
    await recordMiniLayout(userId, next);
    revalidatePath("/app/me");
    return { ok: true as const, note: "Saved." };
  }, "Could not save the room.");
}
