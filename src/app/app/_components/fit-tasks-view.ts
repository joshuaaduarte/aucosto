// Serializable view of a "fit my tasks" plan for the hub plan card and the
// calendar page (server-side formatting; the runtime is TZ-pinned).

import { formatMinutes } from "@/lib/learned-durations";
import { unplacedReasonText } from "@/lib/task-fit";
import type { TaskFitPlan } from "@/lib/services/task-fit";

export type FitTasksView = {
  day: string;
  /** Today tasks with no time yet. */
  count: number;
  rows: Array<{
    taskId: string;
    title: string;
    startIso: string;
    endIso: string;
    timeLabel: string;
    lengthLabel: string;
  }>;
  notFit: Array<{ taskId: string; title: string; reason: string }>;
};

export function toFitTasksView(plan: TaskFitPlan): FitTasksView {
  const time = (date: Date) =>
    date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return {
    day: plan.day,
    count: plan.candidateCount,
    rows: [...plan.placed]
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((block) => ({
      taskId: block.taskId,
      title: block.title,
      startIso: block.startsAt.toISOString(),
      endIso: block.endsAt.toISOString(),
      timeLabel: time(block.startsAt),
      lengthLabel: formatMinutes(block.minutes),
    })),
    notFit: plan.unplaced.map((task) => ({
      taskId: task.taskId,
      title: task.title,
      reason: unplacedReasonText(task.reason),
    })),
  };
}
