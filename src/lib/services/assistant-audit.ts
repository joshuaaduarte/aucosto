import "server-only";
import { prisma } from "@/lib/prisma";

export interface AssistantActionAudit {
  id: string;
  userId: string;
  action: string;
  actor: string;
  riskLevel: string;
  confirmed: boolean;
  status: string; // "previewed" | "executed" | "rejected" | "undone"
  source: {
    channel?: string;
    conversationId?: string;
    userText?: string;
  } | null;
  normalizedInput: Record<string, unknown>;
  previewText: string;
  resultRecordId: string | null;
  resultRecordType: string | null;
  beforeState: Record<string, unknown> | null;
  createdAt: string; // ISO
}

export async function recordAudit(
  entry: Omit<AssistantActionAudit, "id" | "createdAt">,
): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `INSERT INTO assistant_action_audits
       (user_id, action, actor, risk_level, confirmed, status, source,
        normalized_input, preview_text, result_record_id, result_record_type, before_state)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12::jsonb)
     RETURNING id`,
    entry.userId,
    entry.action,
    entry.actor,
    entry.riskLevel,
    entry.confirmed,
    entry.status,
    JSON.stringify(entry.source ?? null),
    JSON.stringify(entry.normalizedInput),
    entry.previewText,
    entry.resultRecordId ?? null,
    entry.resultRecordType ?? null,
    JSON.stringify(entry.beforeState ?? null),
  );
  return rows[0]?.id ?? "";
}

function toAudit(r: Record<string, unknown>): AssistantActionAudit {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    action: String(r.action),
    actor: String(r.actor),
    riskLevel: String(r.risk_level),
    confirmed: Boolean(r.confirmed),
    status: String(r.status),
    source: (r.source ?? null) as AssistantActionAudit["source"],
    normalizedInput: (r.normalized_input ?? {}) as Record<string, unknown>,
    previewText: String(r.preview_text),
    resultRecordId: r.result_record_id ? String(r.result_record_id) : null,
    resultRecordType: r.result_record_type ? String(r.result_record_type) : null,
    beforeState: (r.before_state ?? null) as Record<string, unknown> | null,
    createdAt:
      r.created_at instanceof Date
        ? r.created_at.toISOString()
        : String(r.created_at),
  };
}

const AUDIT_COLUMNS = `id, user_id, action, actor, risk_level, confirmed, status,
            source, normalized_input, preview_text, result_record_id,
            result_record_type, before_state, created_at`;

/**
 * Actions agents carried out since a moment, newest first — the hub's
 * "Added for you today" list. Cosmetic read: returns [] on any failure.
 */
export async function listExecutedAuditsSince(
  userId: string,
  since: Date,
  limit = 30,
): Promise<AssistantActionAudit[]> {
  try {
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT ${AUDIT_COLUMNS}
       FROM assistant_action_audits
       WHERE user_id = $1 AND status = 'executed' AND created_at >= $2
       ORDER BY created_at DESC
       LIMIT $3`,
      userId,
      since,
      limit,
    );
    return rows.map(toAudit);
  } catch (error) {
    console.error("[assistant-audit] executed audits read failed", error);
    return [];
  }
}

/** One audit row, scoped to its owner. */
export async function getAudit(userId: string, id: string): Promise<AssistantActionAudit | null> {
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${AUDIT_COLUMNS}
     FROM assistant_action_audits
     WHERE user_id = $1 AND id::text = $2
     LIMIT 1`,
    userId,
    id,
  );
  return rows[0] ? toAudit(rows[0]) : null;
}

/**
 * Mark an executed action as taken back. Returns false when it was already
 * undone (or never executed), so a double tap can't undo twice.
 */
export async function markAuditUndone(userId: string, id: string): Promise<boolean> {
  const count = await prisma.$executeRawUnsafe(
    `UPDATE assistant_action_audits
     SET status = 'undone'
     WHERE user_id = $1 AND id::text = $2 AND status = 'executed'`,
    userId,
    id,
  );
  return count > 0;
}

/** Put an action back to "executed" when its undo failed part-way. */
export async function restoreAuditExecuted(userId: string, id: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `UPDATE assistant_action_audits
     SET status = 'executed'
     WHERE user_id = $1 AND id::text = $2 AND status = 'undone'`,
    userId,
    id,
  );
}

export async function getRecentAudits(
  userId: string,
  limit = 20,
): Promise<AssistantActionAudit[]> {
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${AUDIT_COLUMNS}
     FROM assistant_action_audits
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    userId,
    limit,
  );
  return rows.map(toAudit);
}

/**
 * When agents executed actions since a moment, oldest first. The usage page
 * uses these to recognise agent-written entries from before events carried
 * meta.via. Cosmetic read: returns [] if the audit table is unavailable.
 */
export async function listExecutedAuditTimes(userId: string, since: Date): Promise<Date[]> {
  try {
    const rows = await prisma.$queryRawUnsafe<{ created_at: Date }[]>(
      `SELECT created_at
       FROM assistant_action_audits
       WHERE user_id = $1 AND status = 'executed' AND created_at >= $2
       ORDER BY created_at ASC
       LIMIT 20000`,
      userId,
      since,
    );
    return rows.map((row) => new Date(row.created_at));
  } catch (error) {
    console.error("[assistant-audit] executed audit times failed", error);
    return [];
  }
}
