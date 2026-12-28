// The if-then plan to show when a watched app opens: the one for the goal
// whose time it is now (a running timer on it, or a planned block for it).
// Composes services only; never throws.

import "server-only";
import { phonePlanNow, type IfThenPlan } from "@/lib/if-then";
import { makeGoalMatcher, planForWeek } from "@/lib/life-budget";
import { listCalendarItems } from "@/lib/services/calendar";
import { getGoalSettings, getIfThenPlans } from "@/lib/services/goals";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { getRunningEntry } from "@/lib/services/time";
import { weekKey } from "@/lib/weekly-review";

export async function loadPhonePlan(userId: string, now: Date): Promise<IfThenPlan | null> {
  try {
    const [state, settings] = await Promise.all([getIfThenPlans(userId), getGoalSettings(userId)]);
    const goals = (planForWeek(settings.plans, weekKey(now)) ?? settings.plans[0])?.goals ?? [];
    if (goals.length === 0 || ![...state.plans.values()].some((plan) => plan.trigger === "phone")) return null;
    const [running, items, projects] = await Promise.all([
      getRunningEntry(userId),
      listCalendarItems(userId, { from: now, to: new Date(now.getTime() + 60_000) }),
      listProjectPickerOptions(userId),
    ]);
    const matcher = makeGoalMatcher(goals, settings.countedAs);
    const projectName = (id: string | null | undefined) => projects.find((project) => project.id === id)?.name ?? null;
    const goalsNow = [
      running
        ? matcher({ label: running.label, category: running.category, project: projectName(running.projectId) })
        : null,
      ...items
        .filter((item) => !item.allDay && item.status !== "cancelled" && item.startsAt <= now && item.endsAt > now)
        .map((item) =>
          matcher({
            label: item.title,
            project: item.sourceTool === "project" ? projectName(item.sourceRefId) : null,
          }),
        ),
    ];
    return phonePlanNow(state, goalsNow);
  } catch (error) {
    console.error("[if-then] phone plan failed", error);
    return null;
  }
}
