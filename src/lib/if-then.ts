// Your own if-then plans: for each goal, the thing that usually gets in the
// way and what you decided to do when it does. Aucosto keeps your sentence
// and hands it back at the moment the obstacle shows up, in your words, not
// its own (Josh, 2026-12-28, from the 100-books research).
//
// Event log only: "goals.if_then_set" (refId = goal id, newest wins, an empty
// answer removes it) and "goals.if_then_answered" (one a day per goal, takes
// the row off Today). Pure; tested in tests/if-then.test.ts.

import { LOW_DAY_SHORT_SLEEP_MINUTES } from "@/lib/low-day";

export const IF_THEN_SET_EVENT = "goals.if_then_set";
export const IF_THEN_ANSWERED_EVENT = "goals.if_then_answered";
export const IF_THEN_MAX = 160;

/** What Aucosto can see happen by itself. */
export const IF_THEN_TRIGGERS = [
  { key: "short_sleep", when: `I sleep under ${LOW_DAY_SHORT_SLEEP_MINUTES / 60} hours`, now: "Short night" },
  { key: "phone", when: "I open Instagram or another watched app during its time", now: "Phone out during its time" },
  { key: "travel", when: "I'm traveling", now: "Travel day" },
  { key: "quiet", when: "it's Thursday and it has had no time", now: "No time yet this week" },
] as const;

export type IfThenTrigger = (typeof IF_THEN_TRIGGERS)[number]["key"];

export type IfThenPlan = {
  goalId: string;
  trigger: IfThenTrigger;
  then: string;
  /** Times you said you did it. */
  used: number;
};

const TRIGGER_KEYS = new Set<string>(IF_THEN_TRIGGERS.map((trigger) => trigger.key));

export function isIfThenTrigger(value: unknown): value is IfThenTrigger {
  return typeof value === "string" && TRIGGER_KEYS.has(value);
}

export const triggerWhen = (key: IfThenTrigger) => IF_THEN_TRIGGERS.find((t) => t.key === key)!.when;
export const triggerNow = (key: IfThenTrigger) => IF_THEN_TRIGGERS.find((t) => t.key === key)!.now;

export type IfThenEvent = { type: string; refId: string | null; meta: unknown; at: Date };
export type IfThenState = {
  plans: Map<string, IfThenPlan>;
  /** "goalId|day" for plans already answered that day. */
  answered: Set<string>;
};

const metaOf = (meta: unknown) => (meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {});

export function ifThenFromEvents(events: readonly IfThenEvent[]): IfThenState {
  const plans = new Map<string, IfThenPlan>();
  const answered = new Set<string>();
  const used = new Map<string, number>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = metaOf(event.meta);
    if (event.type === IF_THEN_SET_EVENT) {
      const then = typeof meta.then === "string" ? meta.then.trim().slice(0, IF_THEN_MAX) : "";
      if (then && isIfThenTrigger(meta.trigger)) {
        plans.set(event.refId, { goalId: event.refId, trigger: meta.trigger, then, used: 0 });
      } else {
        plans.delete(event.refId);
      }
      // A new plan starts its own count, and is live again today.
      used.delete(event.refId);
      for (const key of [...answered]) if (key.startsWith(`${event.refId}|`)) answered.delete(key);
    } else if (event.type === IF_THEN_ANSWERED_EVENT && typeof meta.day === "string") {
      const key = `${event.refId}|${meta.day}`;
      if (meta.undone === true) {
        if (answered.delete(key) && meta.did === true) used.set(event.refId, Math.max(0, (used.get(event.refId) ?? 0) - 1));
        continue;
      }
      if (meta.did === true && !answered.has(key)) used.set(event.refId, (used.get(event.refId) ?? 0) + 1);
      answered.add(key);
    }
  }
  for (const [goalId, plan] of plans) plan.used = used.get(goalId) ?? 0;
  return { plans, answered };
}

/** Thursday to Sunday: late enough in the week that nothing yet means something. */
const lateInWeek = (now: Date) => now.getDay() === 0 || now.getDay() >= 4;

/**
 * The plans whose moment is now, for Today. "phone" plans speak up on the
 * pause and lock screens instead, where the moment happens. A day off is a
 * day off: only a travel plan speaks then.
 */
export function plansForToday(input: {
  state: IfThenState;
  goals: ReadonlyArray<{ id: string; name: string; minutes: number; budgetMinutes: number }>;
  day: string;
  now: Date;
  sleepMinutes: number | null;
  traveling: boolean;
  resting: boolean;
}): Array<IfThenPlan & { goalName: string }> {
  return input.goals.flatMap((goal) => {
    const plan = input.state.plans.get(goal.id);
    if (!plan || input.state.answered.has(`${goal.id}|${input.day}`)) return [];
    const off = input.resting || input.traveling;
    const happening =
      plan.trigger === "travel"
        ? input.traveling
        : plan.trigger === "short_sleep"
          ? !off && input.sleepMinutes !== null && input.sleepMinutes > 0 && input.sleepMinutes < LOW_DAY_SHORT_SLEEP_MINUTES
          : plan.trigger === "quiet"
            ? !off && lateInWeek(input.now) && goal.budgetMinutes > 0 && goal.minutes === 0
            : false;
    return happening ? [{ ...plan, goalName: goal.name }] : [];
  });
}

/** The "phone" plan of the goal whose time it is now: the running timer first, then the block. */
export function phonePlanNow(
  state: IfThenState,
  goalsNow: ReadonlyArray<string | null>,
): IfThenPlan | null {
  for (const goalId of goalsNow) {
    const plan = goalId ? state.plans.get(goalId) : undefined;
    if (plan?.trigger === "phone") return plan;
  }
  return null;
}
