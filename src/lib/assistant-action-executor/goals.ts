// Assistant action executor — set_goals (weekly hours for life goals).

import "server-only";
import { formatMinutes } from "@/lib/learned-durations";
import { GOAL_LIMIT, cleanWords, weekStart, type GoalPlan, type LifeGoal } from "@/lib/life-budget";
import { getGoalSettings, saveGoalPlan } from "@/lib/services/goals";
import { weekKey } from "@/lib/weekly-review";
import { SetGoalsInput } from "./schemas";
import { err, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function newId(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "goal";
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

export async function previewSetGoals(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetGoalsInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { goals: asked, startsWeek, replace } = parsed.data;
  const start = startsWeek ? new Date(`${startsWeek}T12:00:00`) : new Date();
  if (Number.isNaN(start.getTime())) return err("startsWeek must be a real date.");

  const current = (await getGoalSettings(userId)).plans[0]?.goals ?? [];
  const next: LifeGoal[] = replace ? [] : current.map((goal) => ({ ...goal }));
  for (const item of asked) {
    const known = next.find((goal) => same(goal.name, item.name)) ?? current.find((goal) => same(goal.name, item.name));
    if (!known && item.hours === undefined) return err(`"${item.name}" is a new goal, so it needs hours.`);
    const goal: LifeGoal = {
      id: known?.id ?? newId(item.name, new Set([...current, ...next].map((row) => row.id))),
      name: item.newName ?? known?.name ?? item.name,
      minutes: item.hours !== undefined ? Math.round(item.hours * 60) : known!.minutes,
      words: item.words ? cleanWords(item.words) : (known?.words ?? []),
    };
    const at = next.findIndex((row) => row.id === goal.id);
    if (at >= 0) next[at] = goal;
    else next.push(goal);
  }
  if (next.length > GOAL_LIMIT) return err(`At most ${GOAL_LIMIT} goals.`);
  const plan: GoalPlan = { goals: next, startsWeek: weekKey(weekStart(start)) };
  return {
    ok: true,
    previewText: `Goals from ${plan.startsWeek}: ${next.map((goal) => `${goal.name} ${formatMinutes(goal.minutes)}`).join(", ")}`,
    normalizedInput: { plan },
    warnings: [],
  };
}

export async function executeSetGoals(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const plan = await saveGoalPlan(userId, n.plan as GoalPlan);
  return {
    ok: true,
    recordId: plan.startsWeek,
    recordType: "Goals",
    summary: `Goals set from ${plan.startsWeek}: ${plan.goals.map((goal) => `${goal.name} ${formatMinutes(goal.minutes)}`).join(", ")}`,
  };
}
