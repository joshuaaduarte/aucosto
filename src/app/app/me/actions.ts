"use server";

// Mini Josh's one-tap fixes. Each delegates to its tool's service.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logMeal } from "@/lib/health-confirmations";
import { isTeethHabitTitle, TEETH_HABIT_TITLE } from "@/lib/mini-me";
import { withViewer } from "@/lib/server-action";
import { createHabit, listHabits, logHabitProgress } from "@/lib/services/habits";
import { startEntry } from "@/lib/services/time";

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
