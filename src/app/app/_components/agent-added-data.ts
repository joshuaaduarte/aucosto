import "server-only";
import { agentActorLabel, agentRowText, agentUndoKind } from "@/lib/assistant-undo";
import { listExecutedAuditsSince } from "@/lib/services/assistant-audit";

export type AgentAddedRow = {
  id: string;
  text: string;
  /** e.g. "Claude · 7:42 AM" */
  meta: string;
  canUndo: boolean;
};

const QUIET_WITHOUT_RECORD = new Set([
  "fit_tasks_into_day",
  "plan_days",
  "relink_people",
  "tidy_tasks",
  "shift_rest_of_day",
  "join_activity_names",
]);

/**
 * What agents (Claude and others) filed today, newest first, for the hub.
 * Cosmetic: never throws.
 */
export async function loadAgentAddedRows(userId: string, since: Date): Promise<AgentAddedRow[]> {
  try {
    const audits = await listExecutedAuditsSince(userId, since, 30);
    // Dry runs and sweeps that created no single record (a fit preview, a
    // people catch-up, a task tidy) have their own lines on the hub, or none.
    return audits
      .filter((audit) => !(QUIET_WITHOUT_RECORD.has(audit.action) && !audit.resultRecordId))
      .map((audit) => ({
      id: audit.id,
      text: agentRowText(audit.previewText, audit.action),
      meta: `${agentActorLabel(audit.actor)} · ${new Date(audit.createdAt).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })}`,
      canUndo: agentUndoKind(audit) !== null,
    }));
  } catch (error) {
    console.error("[agent-added] load failed", error);
    return [];
  }
}
