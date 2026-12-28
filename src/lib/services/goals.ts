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
import {
  IF_THEN_ANSWERED_EVENT,
  IF_THEN_MAX,
  IF_THEN_SET_EVENT,
  ifThenFromEvents,
  type IfThenState,
  type IfThenTrigger,
} from "@/lib/if-then";

/** One list for every goals read, so a page's reads share a single query. */
const GOAL_EVENTS = [GOALS_SET_EVENT, GOALS_COUNTED_AS_EVENT, IF_THEN_SET_EVENT, IF_THEN_ANSWERED_EVENT];

/** Saved goals (newest save first) and the activity answers. Empty on failure. */
export async function getGoalSettings(userId: string): Promise<{ plans: GoalPlan[]; countedAs: CountedAs }> {
  requireCan(userId, "goals", "read");
  try {
    const events = await listEventsOfTypes(userId, GOAL_EVENTS);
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

/** Your if-then plans by goal (rules: src/lib/if-then.ts). Empty on failure. */
export async function getIfThenPlans(userId: string): Promise<IfThenState> {
  requireCan(userId, "goals", "read");
  try {
    return ifThenFromEvents(await listEventsOfTypes(userId, GOAL_EVENTS));
  } catch (error) {
    console.error("[goals] if-then read failed", error);
    return { plans: new Map(), answered: new Set() };
  }
}

/** Save a goal's plan; an empty `then` removes it. */
export async function setIfThenPlan(
  userId: string,
  goalId: string,
  plan: { trigger: IfThenTrigger; then: string },
): Promise<void> {
  requireCan(userId, "goals", "write");
  await recordEvent({
    userId,
    tool: "goals",
    type: IF_THEN_SET_EVENT,
    refId: goalId,
    meta: { trigger: plan.trigger, then: plan.then.trim().slice(0, IF_THEN_MAX) },
  });
}

/** Today's answer to a plan that came up. `undone` takes it back. */
export async function answerIfThenPlan(
  userId: string,
  goalId: string,
  answer: { day: string; did: boolean; undone?: boolean },
): Promise<void> {
  requireCan(userId, "goals", "write");
  await recordEvent({
    userId,
    tool: "goals",
    type: IF_THEN_ANSWERED_EVENT,
    refId: goalId,
    meta: { day: answer.day, did: answer.did, ...(answer.undone ? { undone: true } : {}) },
  });
}
