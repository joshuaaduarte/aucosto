// What the hub's "Added for you today" list can take back, and how it words
// each row. Pure: the list reads agent actions from the audit log and this
// decides, per action, whether a one-tap undo exists.

export type AgentUndoKind =
  | "task"
  | "calendar"
  | "time"
  | "habit"
  | "home_items"
  | "habit_archive"
  | "habit_merge"
  | "task_fit"
  | "day_draft"
  | "day_shift"
  | "health_log"
  | "pick";

/**
 * Only actions that created exactly one new thing (or one batch of list
 * items) can be undone by removing it, plus habit archives and merges, which
 * keep everything they touched and can be put back, and the two day-shaping
 * batches (fit_tasks_into_day, draft_day_from_template, plan_days), which remove the
 * blocks they added, and shift_rest_of_day, which puts moved blocks back.
 * Other edits,
 * completions, timers and reflections are shown without an undo.
 */
const UNDO_BY_ACTION: Record<string, AgentUndoKind> = {
  create_task: "task",
  create_calendar_block: "calendar",
  log_time_entry: "time",
  log_habit: "habit",
  add_home_list_items: "home_items",
  archive_habit: "habit_archive",
  merge_habits: "habit_merge",
  fit_tasks_into_day: "task_fit",
  draft_day_from_template: "day_draft",
  plan_days: "day_draft",
  shift_rest_of_day: "day_shift",
  log_meal: "health_log",
  log_drink: "health_log",
  add_pick: "pick",
};

export function agentUndoKind(audit: {
  action: string;
  status: string;
  resultRecordId: string | null;
}): AgentUndoKind | null {
  if (audit.status !== "executed" || !audit.resultRecordId) return null;
  return UNDO_BY_ACTION[audit.action] ?? null;
}

/** Who wrote it, in words a person would use. */
export function agentActorLabel(actor: string): string {
  const key = actor.trim().toLowerCase();
  if (!key || key === "assistant" || key === "mcp" || key === "agent") return "An agent";
  if (key.includes("claude")) return "Claude";
  return actor.trim().slice(0, 24);
}

/** First line of an action's summary, trimmed for a single list row. */
export function agentRowText(summary: string, action: string): string {
  const first = summary.split("\n")[0]?.trim() ?? "";
  if (first) return first.length > 110 ? `${first.slice(0, 109)}…` : first;
  return action.replace(/_/g, " ");
}
