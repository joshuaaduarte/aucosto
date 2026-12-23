// Life goals and their weekly hours. Event log only, no table: a save is one
// "goals.set" event (all goals + the Monday they start), and "count this
// activity toward X" is one "goals.counted_as" event per activity name.
// Rules in src/lib/life-budget.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";
import {
  GOALS_COUNTED_AS_EVENT,
  GOALS_SET_EVENT,
  countedAsFrom,
  goalPlans,
  parseGoalPlan,
  type CountedAs,
  type GoalPlan,
} from "@/lib/life-budget";

/** Saved goals (newest save first) and the activity answers. Empty on failure. */
export async function getGoalSettings(userId: string): Promise<{ plans: GoalPlan[]; countedAs: CountedAs }> {
  requireCan(userId, "goals", "read");
  try {
    const events = await listEventsOfTypes(userId, [GOALS_SET_EVENT, GOALS_COUNTED_AS_EVENT]);
    return {
      plans: goalPlans(events.filter((event) => event.type === GOALS_SET_EVENT)),
      countedAs: countedAsFrom(events.filter((event) => event.type === GOALS_COUNTED_AS_EVENT)),
    };
  } catch (error) {
    console.error("[goals] read failed", error);
    return { plans: [], countedAs: new Map() };
  }
}

export async function saveGoalPlan(userId: string, plan: GoalPlan): Promise<GoalPlan> {
  requireCan(userId, "goals", "write");
  const clean = parseGoalPlan(plan);
  if (!clean || clean.goals.length === 0) throw new Error("Keep at least one goal.");
  await recordEvent({ userId, tool: "goals", type: GOALS_SET_EVENT, refId: clean.startsWeek, meta: clean });
  return clean;
}

/** goalId null = counts toward nothing, "auto" = back to the goals' own words. */
export async function setCountedAs(userId: string, activityKey: string, goalId: string | null): Promise<void> {
  requireCan(userId, "goals", "write");
  const key = activityKey.trim().slice(0, 200);
  if (!key) throw new Error("Unknown activity.");
  await recordEvent({ userId, tool: "goals", type: GOALS_COUNTED_AS_EVENT, refId: key, meta: { goalId } });
}
