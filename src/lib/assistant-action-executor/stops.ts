// Answering a phone stop for the person (they said where they were): yes /
// another name, skip, or undo a wrong answer (its time entry goes too).
// Stop ids come from GET /api/assistant/stops.

import { confirmStop, skipStop, undoStop } from "@/lib/day-recap";
import { isStopId } from "@/lib/day-stops";
import { AnswerStopInput } from "./schemas";
import { err, err2, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

export async function previewAnswerStop(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = AnswerStopInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const input = parsed.data;
  if (!isStopId(input.id)) return err("Unknown stop id. Read ids from GET /api/assistant/stops.");
  const text =
    input.answer === "undo"
      ? `Undo the answer to stop ${input.id}`
      : input.answer === "skip"
        ? `Skip stop ${input.id}`
        : `Log stop ${input.id}${input.name ? ` as ${input.name}` : " as guessed"}`;
  return { ok: true, previewText: text, normalizedInput: input, warnings: [] };
}

export async function executeAnswerStop(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const id = String(n.id);
  try {
    if (n.answer === "undo") {
      await undoStop(userId, id);
      return { ok: true, recordId: id, recordType: "Stop", summary: "Took back the answer to that stop" };
    }
    if (n.answer === "skip") {
      await skipStop(userId, id);
      return { ok: true, recordId: id, recordType: "Stop", summary: "Skipped that stop" };
    }
    const name = typeof n.name === "string" && n.name.trim() ? n.name.trim() : undefined;
    const result = await confirmStop({ userId, financeUserId: null }, id, name ? { name } : {});
    return { ok: true, recordId: result.entryId ?? id, recordType: result.entryId ? "TimeEntry" : "Stop", summary: `Logged ${result.label}` };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Couldn't answer that stop.");
  }
}
