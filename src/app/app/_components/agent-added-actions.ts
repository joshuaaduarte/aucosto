"use server";

import { setPickState } from "@/lib/services/better-picks";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { agentUndoKind } from "@/lib/assistant-undo";
import { parseListItemsInput } from "@/lib/home";
import { removeHealthLog } from "@/lib/meal-log";
import { getHouseholdMembership } from "@/lib/household";
import { withViewer } from "@/lib/server-action";
import { getAudit, markAuditUndone, restoreAuditExecuted } from "@/lib/services/assistant-audit";
import { deleteCalendarItem } from "@/lib/services/calendar";
import { undoDayDraft } from "@/lib/services/day-draft";
import { undoTaskFit } from "@/lib/services/task-fit";
import { undoLiveShift } from "@/lib/services/live-day";
import { deleteDoItem } from "@/lib/services/do";
import { archiveHabit, removeLatestHabitEntryCreatedBetween, unmergeHabit } from "@/lib/services/habits";
import { removeHomeListItemsAddedSince } from "@/lib/services/home";
import { deleteEntry } from "@/lib/services/time";

/** How far before its audit row an agent's write can have landed. */
const WRITE_WINDOW_MS = 2 * 60 * 1000;

/** Take back one thing an agent added today. */
export async function undoAgentActionAction(
  auditId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z.string().min(1).max(100).safeParse(auditId);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };

  return withViewer(async (userId) => {
    const audit = await getAudit(userId, parsed.data);
    const kind = audit ? agentUndoKind(audit) : null;
    if (!audit || !kind || !audit.resultRecordId) {
      return { ok: false as const, error: "This one can't be undone here." };
    }
    // Claim the row first so a double tap can't undo twice.
    if (!(await markAuditUndone(userId, audit.id))) {
      return { ok: false as const, error: "Already undone." };
    }

    const recordId = audit.resultRecordId;
    const at = new Date(audit.createdAt);
    const from = new Date(at.getTime() - WRITE_WINDOW_MS);
    try {
      if (kind === "task") {
        await deleteDoItem(userId, recordId);
      } else if (kind === "calendar") {
        await deleteCalendarItem(userId, recordId);
      } else if (kind === "time") {
        await deleteEntry(userId, recordId);
      } else if (kind === "habit") {
        await removeLatestHabitEntryCreatedBetween(userId, recordId, from, at);
      } else if (kind === "habit_archive") {
        // Flip it back the other way (archive ↔ reopen).
        await archiveHabit(userId, recordId, audit.normalizedInput.reopen === true);
      } else if (kind === "habit_merge") {
        await unmergeHabit(userId, recordId);
      } else if (kind === "task_fit") {
        await undoTaskFit(userId, recordId);
      } else if (kind === "day_draft") {
        // plan_days files several days as one row.
        for (const day of recordId.split(",")) await undoDayDraft(userId, day);
      } else if (kind === "day_shift") {
        await undoLiveShift(userId, recordId);
      } else if (kind === "health_log") {
        await removeHealthLog(userId, recordId);
      } else if (kind === "pick") {
        await setPickState(userId, recordId, "hidden");
      } else {
        const membership = await getHouseholdMembership(userId);
        const homeUserId = membership && !membership.removed ? membership.dataUserId : userId;
        const items = audit.normalizedInput.items;
        const titles = typeof items === "string" ? parseListItemsInput(items) : [];
        await removeHomeListItemsAddedSince(homeUserId, recordId, titles, from);
      }
    } catch (error) {
      await restoreAuditExecuted(userId, audit.id).catch(() => undefined);
      throw error;
    }

    for (const path of ["/app", "/app/do", "/app/calendar", "/app/time", "/app/habits", "/app/home", "/app/health"]) {
      revalidatePath(path);
    }
    return { ok: true as const };
  }, "Could not undo that.");
}
