// The time service calls these when an entry finishes or is deleted, so a
// habit named like the entry ticks (or unticks) itself. The work runs after
// the response, like people-link-schedule.ts, and never fails the write.
//
// The orchestrator is loaded lazily: it uses the time service, which imports
// this module.

import "server-only";
import { after } from "next/server";

function run(task: () => Promise<unknown>): void {
  if (process.env.VITEST) return;
  const guarded = async () => {
    await task().catch((error) => {
      console.error("[habit-from-time] failed", error);
    });
  };
  try {
    after(guarded);
  } catch {
    // Outside a request (scripts, crons that call services directly).
    void guarded();
  }
}

export function scheduleHabitCredit(userId: string, entryId: string): void {
  run(async () => (await import("@/lib/habit-from-time")).creditHabitsFromEntry(userId, entryId));
}

export function scheduleHabitUncredit(userId: string, entryId: string): void {
  run(async () => (await import("@/lib/habit-from-time")).uncreditHabitsFromEntry(userId, entryId));
}

/** After the response: the deleted entry came back, so do the ticks it gave. */
export function scheduleHabitRecredit(userId: string, entryId: string): void {
  run(async () => (await import("@/lib/habit-from-time")).recreditHabitsFromEntry(userId, entryId));
}
