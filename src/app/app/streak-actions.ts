"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { restDayRange, streakDayKey } from "@/lib/app-streak";
import { withViewer } from "@/lib/server-action";
import { loadAccountedProgress } from "@/lib/game-data";
import { ACCOUNTED_TITLE, challengeProgress, type ChallengeProgress } from "@/lib/game";
import { listHabitEntriesBetween, listHabits } from "@/lib/services/habits";
import {
  setLowDay,
  setLowDayStep,
  setRestDays,
  setRestMenu,
  startChallenge,
  stopChallenge,
} from "@/lib/services/streaks";

export type RestDaysResult = { ok: true } | { ok: false; error: string };

const Input = z.object({
  from: z.string().max(10),
  to: z.string().max(10),
  rest: z.boolean(),
});

function revalidateStreaks() {
  revalidatePath("/app");
  revalidatePath("/app/home");
  revalidatePath("/app/habits");
  revalidatePath("/app/settings");
  revalidatePath("/app/insights/usage");
}

/**
 * Mark days from `from` to `to` as rest days (or clear them). Rest days start
 * today or later; clearing works on any day from today on as well.
 */
export async function setRestDaysAction(input: {
  from: string;
  to: string;
  rest: boolean;
}): Promise<RestDaysResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick the days." };
  const range = restDayRange(parsed.data.from, parsed.data.to, new Date());
  if (!range.ok) return range;
  const result = await withViewer(async (userId) => {
    await setRestDays(userId, range.days, parsed.data.rest);
    revalidateStreaks();
    return { ok: true as const };
  }, "Could not save rest days.");
  return result;
}

/** One tap from the streak line: rest today, or undo it. */
export async function setRestTodayAction(rest: boolean): Promise<RestDaysResult> {
  const today = streakDayKey(new Date());
  return setRestDaysAction({ from: today, to: today, rest: z.boolean().parse(rest) });
}

// ── 7-day challenges ───────────────────────────────────────────────────────

export type ChallengeResult =
  | { ok: true; progress: ChallengeProgress | null }
  | { ok: false; error: string };

const ChallengeInput = z.object({
  kind: z.enum(["habit", "app", "accounted"]),
  habitId: z.string().max(100).nullable().optional(),
  target: z.number().int().min(3).max(7),
});

/**
 * Start a 7-day challenge today. A habit challenge counts days the habit is
 * ticked (by hand, by Claude, or from Apple Health); an app challenge counts
 * showed-up days; an accounted one counts days the day strip knows 80% of.
 * The title is the habit's own name, read server-side.
 */
export async function startChallengeAction(input: {
  kind: "habit" | "app" | "accounted";
  habitId?: string | null;
  target: number;
}): Promise<ChallengeResult> {
  const parsed = ChallengeInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a habit and how many days." };
  return withViewer(async (userId) => {
    const now = new Date();
    let title = parsed.data.kind === "accounted" ? ACCOUNTED_TITLE : "Show up in Aucosto";
    if (parsed.data.kind === "habit") {
      const habits = await listHabits(userId);
      const habit = habits.find((h) => h.id === parsed.data.habitId);
      if (!habit) throw new Error("That habit isn't there anymore.");
      title = habit.title;
    }
    const challenge = await startChallenge(
      userId,
      { kind: parsed.data.kind, habitId: parsed.data.habitId ?? null, title, target: parsed.data.target },
      now,
    );
    revalidateStreaks();
    if (challenge.kind === "accounted") {
      return { ok: true as const, progress: await loadAccountedProgress(userId, challenge, now) };
    }
    // Today's tick may already be in: count it so the line is right at once.
    let doneDays = new Set<string>();
    if (challenge.kind === "habit") {
      const from = new Date(now);
      from.setHours(0, 0, 0, 0);
      const entries = await listHabitEntriesBetween(userId, { from, to: now });
      doneDays = new Set(
        entries.filter((e) => e.habitId === challenge.habitId).map((e) => streakDayKey(e.loggedAt)),
      );
    }
    return { ok: true as const, progress: challengeProgress(challenge, doneDays, now) };
  }, "Could not start the challenge.");
}

export async function stopChallengeAction(id: string): Promise<ChallengeResult> {
  const parsed = z.string().min(1).max(100).safeParse(id);
  if (!parsed.success) return { ok: false, error: "Nothing to stop." };
  return withViewer(async (userId) => {
    await stopChallenge(userId, parsed.data);
    revalidateStreaks();
    return { ok: true as const, progress: null };
  }, "Could not stop the challenge.");
}

// ── Low days and the rest menu ─────────────────────────────────────────────

export type LowDayResult = { ok: true } | { ok: false; error: string };

/** Today becomes a low day (or a full day again). */
export async function setLowDayAction(on: boolean): Promise<LowDayResult> {
  const value = z.boolean().safeParse(on);
  if (!value.success) return { ok: false, error: "Bad request." };
  return withViewer(async (userId) => {
    await setLowDay(userId, streakDayKey(new Date()), value.data);
    revalidateStreaks();
    return { ok: true as const };
  }, "Could not switch the day.");
}

const StepInput = z.object({ step: z.string().min(1).max(20), done: z.boolean() });

/** Tick one step of today's low-day list. */
export async function setLowDayStepAction(input: { step: string; done: boolean }): Promise<LowDayResult> {
  const parsed = StepInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Bad request." };
  return withViewer(async (userId) => {
    await setLowDayStep(userId, streakDayKey(new Date()), parsed.data.step, parsed.data.done);
    revalidateStreaks();
    return { ok: true as const };
  }, "Could not save that.");
}

const MenuInput = z.array(z.string().max(200)).max(20);

/** Save the rest menu; returns what was kept. */
export async function setRestMenuAction(
  items: string[],
): Promise<{ ok: true; items: string[] } | { ok: false; error: string }> {
  const parsed = MenuInput.safeParse(items);
  if (!parsed.success) return { ok: false, error: "Too many items." };
  return withViewer(async (userId) => {
    const saved = await setRestMenu(userId, parsed.data);
    revalidatePath("/app");
    revalidatePath("/app/pause");
    return { ok: true as const, items: saved };
  }, "Could not save the menu.");
}
