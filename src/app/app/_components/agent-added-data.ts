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

/**
 * What agents (Claude and others) filed today, newest first, for the hub.
 * Cosmetic: never throws.
 */
export async function loadAgentAddedRows(userId: string, since: Date): Promise<AgentAddedRow[]> {
  try {
    const audits = await listExecutedAuditsSince(userId, since, 30);
    // A dry run (fit_tasks_into_day with preview: true) added nothing.
    return audits
      .filter((audit) => !(audit.action === "fit_tasks_into_day" && !audit.resultRecordId))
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
