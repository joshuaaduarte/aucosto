// Assistant action executor — Do-task actions.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { createDoItem, updateDoItem, getDoItemSummary } from "@/lib/services/do";
import { mergeDates, type TaskDatesPatch } from "@/lib/services/do/dates";
import { previewTaskSink, runTaskSink } from "@/lib/services/do/tidy";
import { NO_DATES, dayLabel, dueLabel, effectiveLane, repeatLabel, todayKeyNow, type TaskDates } from "@/lib/do-dates";
import { AREA_LABEL } from "@/lib/task-areas";
import { laneWord, tidyHeadline, type TidyLane } from "@/lib/do-tidy";
import { CompleteTaskInput, CreateTaskInput, TidyTasksInput, UpdateTaskInput } from "./schemas";
import { err, err2, idNotFound, resolveProjectByName, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

/** The date fields an agent sent, "" read as null (clear). */
function datesPatchFrom(input: { startOn?: string | null; dueOn?: string | null; repeat?: string | null }): TaskDatesPatch {
  const read = (value: string | null | undefined) => (value === undefined ? undefined : value ? value : null);
  return { startOn: read(input.startOn), dueOn: read(input.dueOn), repeat: read(input.repeat) };
}

function datesLines(dates: TaskDates): string[] {
  const today = todayKeyNow();
  return [
    dates.startOn ? `When: ${dayLabel(dates.startOn, today)} (${dates.startOn})` : null,
    dates.dueOn ? `Deadline: ${dueLabel(dates.dueOn, today)} (${dates.dueOn})` : null,
    dates.repeat ? `Repeats: ${repeatLabel(dates.repeat)}` : null,
  ].filter((line): line is string => Boolean(line));
}

export async function previewCreateTask(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = CreateTaskInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { title, projectName, bucket, notes } = parsed.data;
  const warnings: string[] = [];
  let projectId: string | null = null;
  let resolvedProjectName: string | null = null;

  if (projectName) {
    const resolved = await resolveProjectByName(userId, projectName);
    if (resolved.found) {
      projectId = resolved.match.id;
      resolvedProjectName = resolved.match.name;
    } else {
      const skipNote = "Task will be created without a project.";
      if (resolved.suggestion) {
        warnings.push(`"${projectName}" is close to "${resolved.suggestion}" but not an exact match — not linked. ${skipNote} Pass the exact name to link it.`);
      } else if (resolved.candidates.length > 0) {
        const names = resolved.candidates.map((c) => c.name).join(", ");
        warnings.push(`Multiple projects matched "${projectName}" (${names}) — skipping to avoid a wrong link. ${skipNote}`);
      } else {
        warnings.push(`No project matched "${projectName}" — skipping. ${skipNote}`);
      }
    }
  }

  // "backlog" → "someday" (no backlog lane in the service)
  const lane = bucket === "backlog" ? "someday" : bucket;
  let dates: TaskDates;
  try {
    dates = mergeDates(NO_DATES, datesPatchFrom(parsed.data));
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
  const normalizedInput: Record<string, unknown> = { title, lane, projectId, notes: notes ?? null, ...dates };

  const lines: string[] = [`Create task: ${title}`];
  if (resolvedProjectName) lines.push(`Project: ${resolvedProjectName}`);
  lines.push(`Lane: ${lane}`);
  lines.push(...datesLines(dates));
  const shows = effectiveLane({ lane, status: "ready", ...dates }, todayKeyNow());
  if (shows !== lane) lines.push(`Shows in: ${shows}`);

  return {
    ok: true,
    previewText: lines.join("\n"),
    normalizedInput,
    warnings,
  };
}

export async function previewCompleteTask(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = CompleteTaskInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { taskId } = parsed.data;
  const task = await getDoItemSummary(userId, taskId);
  if (!task) {
    return err(
      idNotFound(
        "Task",
        taskId,
        "list tasks via GET /api/assistant/tasks to get a valid task id",
      ),
    );
  }
  if (task.status === "done") {
    return err(`Task "${task.title}" is already done`);
  }

  return {
    ok: true,
    previewText: `Complete task "${task.title}" (currently [${task.lane}])`,
    normalizedInput: { taskId, beforeTitle: task.title, beforeLane: task.lane },
    warnings: [],
  };
}

export async function previewUpdateTask(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = UpdateTaskInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { taskId, title, bucket, area, projectName } = parsed.data;
  const task = await getDoItemSummary(userId, taskId);
  const datesPatch = datesPatchFrom(parsed.data);
  if (!task) {
    return err(
      idNotFound(
        "Task",
        taskId,
        "list tasks via GET /api/assistant/tasks to get a valid task id",
      ),
    );
  }

  const warnings: string[] = [];
  let projectId: string | undefined | null = undefined;
  let resolvedProjectName: string | null = null;

  if (projectName !== undefined) {
    if (projectName === "") {
      projectId = null;
    } else {
      const resolved = await resolveProjectByName(userId, projectName);
      if (resolved.found) {
        projectId = resolved.match.id;
        resolvedProjectName = resolved.match.name;
      } else {
        const skipNote = "Project will not be changed.";
        if (resolved.suggestion) {
          warnings.push(`"${projectName}" is close to "${resolved.suggestion}" but not an exact match — not linked. ${skipNote} Pass the exact name to link it.`);
        } else if (resolved.candidates.length > 0) {
          const names = resolved.candidates.map((c) => c.name).join(", ");
          warnings.push(`Multiple projects matched "${projectName}" (${names}) — skipping to avoid a wrong link. ${skipNote}`);
        } else {
          warnings.push(`No project matched "${projectName}" — skipping. ${skipNote}`);
        }
      }
    }
  }

  const normalizedInput: Record<string, unknown> = {
    taskId,
    beforeTitle: task.title,
    beforeLane: task.lane,
  };
  if (title !== undefined) normalizedInput.title = title;
  if (bucket !== undefined) normalizedInput.lane = bucket;
  if (projectId !== undefined) normalizedInput.projectId = projectId;

  if (area !== undefined && area !== (task.bucket ?? null)) normalizedInput.area = area;

  const currentDates: TaskDates = { startOn: task.startOn, dueOn: task.dueOn, repeat: task.repeat };
  let nextDates: TaskDates;
  try {
    nextDates = mergeDates(currentDates, datesPatch);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }

  const changes: string[] = [];
  for (const key of ["startOn", "dueOn", "repeat"] as const) {
    if (nextDates[key] !== currentDates[key]) {
      normalizedInput[key] = nextDates[key];
      changes.push(`${key} → ${nextDates[key] ?? "none"}`);
    }
  }
  if (title !== undefined && title !== task.title) changes.push(`title → "${title}"`);
  if (bucket !== undefined && bucket !== task.lane) changes.push(`lane → [${bucket}]`);
  if ("area" in normalizedInput) changes.push(`area → ${area ? AREA_LABEL[area] : "automatic"}`);
  if (projectId !== undefined) {
    if (projectId === task.projectId) {
      // Already on this project — not a change.
      projectId = undefined;
      delete normalizedInput.projectId;
    } else {
      changes.push(
        projectId === null ? `project → none` : `project → "${resolvedProjectName}"`,
      );
    }
  }
  if (changes.length === 0) {
    return err(
      "No changes specified — pass at least one of: title, bucket, area, projectName, startOn, dueOn, repeat",
    );
  }

  return {
    ok: true,
    previewText: `Update task "${task.title}": ${changes.join(", ")}`,
    normalizedInput,
    warnings,
  };
}

export async function executeCreateTask(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const item = await createDoItem(userId, {
    title: String(n.title),
    lane: (n.lane as "today" | "next" | "later" | "someday") ?? "someday",
    projectId: n.projectId ? String(n.projectId) : null,
    notes: n.notes ? String(n.notes) : null,
    startOn: (n.startOn as string | null | undefined) ?? null,
    dueOn: (n.dueOn as string | null | undefined) ?? null,
    repeat: (n.repeat as string | null | undefined) ?? null,
  });
  return {
    ok: true,
    recordId: item.id,
    recordType: "DoItem",
    summary:
      item.effectiveLane !== item.lane
        ? `Created task "${item.title}" in [${item.lane}] (shows in [${item.effectiveLane}]${item.startOn ? ` from ${item.startOn}` : ""}${item.dueOn ? `, due ${item.dueOn}` : ""})`
        : `Created task "${item.title}" in [${item.lane}]${item.dueOn ? ` (due ${item.dueOn})` : ""}${item.repeat ? ` (${item.repeat})` : ""}`,
  };
}

export async function executeCompleteTask(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const updated = await updateDoItem(userId, String(n.taskId), { status: "done" });
  if (!updated) return err2(`Task "${n.taskId}" not found`);
  return {
    ok: true,
    recordId: updated.id,
    recordType: "DoItem",
    summary: `Completed task "${updated.title}"`,
  };
}

export async function executeUpdateTask(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const patch: Parameters<typeof updateDoItem>[2] = {};
  if (n.title !== undefined && n.title !== null) patch.title = String(n.title);
  if (n.lane !== undefined && n.lane !== null)
    patch.lane = n.lane as "today" | "next" | "later" | "someday";
  if ("area" in n) patch.bucket = n.area ? String(n.area) : null;
  if ("projectId" in n) patch.projectId = n.projectId ? String(n.projectId) : null;
  for (const key of ["startOn", "dueOn", "repeat"] as const) {
    if (key in n) patch[key] = (n[key] as string | null) ?? null;
  }

  const updated = await updateDoItem(userId, String(n.taskId), patch);
  if (!updated) return err2(`Task "${n.taskId}" not found`);
  return {
    ok: true,
    recordId: updated.id,
    recordType: "DoItem",
    summary: `Updated task "${updated.title}"`,
  };
}

function describeMoves(moves: Array<{ title: string; from: TidyLane; to: TidyLane }>): string {
  return moves
    .slice(0, 40)
    .map((move) => `- ${move.title} (${laneWord(move.from)} → ${laneWord(move.to)})`)
    .join("\n");
}

export async function previewTidyTasks(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = TidyTasksInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const moves = await previewTaskSink(userId);
  const text =
    moves.length === 0
      ? "No old tasks to move."
      : `${tidyHeadline(moves).replace(" moved ", " would move ")}\n${describeMoves(moves)}`;
  return {
    ok: true,
    previewText: text,
    normalizedInput: { preview: parsed.data.preview === true },
    warnings: [],
  };
}

export async function executeTidyTasks(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  if (n.preview === true) {
    const moves = await previewTaskSink(userId);
    return {
      ok: true,
      recordId: null,
      recordType: null,
      summary:
        moves.length === 0
          ? "No old tasks to move."
          : `Would move:\n${describeMoves(moves)}`,
      details: { applied: false, moves: moves.map(({ id, title, from, to }) => ({ id, title, from, to })) },
    };
  }
  const { moves, eventId } = await runTaskSink(userId, new Date(), { source: "agent" });
  return {
    ok: true,
    recordId: eventId,
    recordType: moves.length > 0 ? "DoTidy" : null,
    summary:
      moves.length === 0
        ? "No old tasks to move."
        : `${tidyHeadline(moves)} Undo is on the hub.\n${describeMoves(moves)}`,
    details: { applied: true, moves: moves.map(({ id, title, from, to }) => ({ id, title, from, to })) },
  };
}
