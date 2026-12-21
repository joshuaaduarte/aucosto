import "server-only";
import { neediestGoal, type BudgetWeek } from "@/lib/life-budget";
import { loadOpenSlots } from "@/lib/life-budget-data";
import type { SlotChoice } from "./book-hour";

/** Props for <BookHour>, or null when every goal is funded or the week is full. */
export async function loadBookHour(
  userId: string,
  view: BudgetWeek | null,
  now: Date,
): Promise<{ goalName: string; title: string; slots: SlotChoice[] } | null> {
  const goal = view ? neediestGoal(view) : null;
  if (!goal) return null;
  const slots = await loadOpenSlots(userId, now);
  if (slots.length === 0) return null;
  return {
    goalName: goal.name,
    // Named after what you usually do for it, so time logged from the block counts.
    title: goal.usual ?? goal.name,
    slots: slots.map((slot) => ({
      iso: slot.startsAt.toISOString(),
      label: slot.startsAt.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }),
    })),
  };
}
