// Assistant action executor — Calendar actions.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { createCalendarItem, getCalendarItem, updateCalendarItem, deleteCalendarItem, lockDayPlan } from "@/lib/services/calendar";
import { draftLengthLabel, leftOutLine, templateLearningLine } from "@/lib/day-template";
import type { BuiltDay } from "@/lib/day-builder";
import { buildDays, planDays } from "@/lib/day-builder-data";
import { draftDayFromTemplate, getDayDraft } from "@/lib/services/day-draft";
import { addTaskFitBlocks, getTaskFitPlan } from "@/lib/services/task-fit";
import { partTitle, unplacedReasonText } from "@/lib/task-fit";
import { formatMinutes } from "@/lib/learned-durations";
import { applyLiveShift, getLiveDay } from "@/lib/services/live-day";
import { liveLine } from "@/lib/live-day";
import { joinActivityNames, unjoinActivityName } from "@/lib/services/activity-names";
import { CreateCalendarBlockInput, DeleteCalendarEventInput, DraftDayFromTemplateInput, FitTasksIntoDayInput, JoinActivityNamesInput, PlanDaysInput, LockDayPlanInput, ShiftRestOfDayInput, UpdateCalendarEventInput } from "./schemas";
import { err, err2, idNotFound, localDatePart, localTimePart, parseLocalDateTimeStrict, resolveOptionalProject, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

export async function previewCreateCalendarBlock(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = CreateCalendarBlockInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { title, date, startTime, endTime, notes, projectName, location } = parsed.data;

  const startsAt = parseLocalDateTimeStrict(date, startTime);
  if (!startsAt.ok) return err(`Invalid startTime: ${startsAt.error}`);
  const endsAt = parseLocalDateTimeStrict(date, endTime);
  if (!endsAt.ok) return err(`Invalid endTime: ${endsAt.error}`);
  if (endsAt.date <= startsAt.date) {
    return err(
      `End time must be after start time (got ${startTime}–${endTime} on ${date})`,
    );
  }

  const project = await resolveOptionalProject(
    userId,
    projectName,
    "Block will be created without a project link.",
  );

  return {
    ok: true,
    previewText: `Create calendar block "${title}" on ${date} ${startTime}–${endTime}${project.projectLabel ? ` · ${project.projectLabel}` : ""}`,
    normalizedInput: {
      title,
      startsAtIso: startsAt.date.toISOString(),
      endsAtIso: endsAt.date.toISOString(),
      notes: notes ?? null,
      location: location?.trim() || null,
      projectId: project.projectId,
    },
    warnings: project.warnings,
  };
}

export async function previewUpdateCalendarEvent(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = UpdateCalendarEventInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { eventId, title, date, startTime, endTime, notes, location } = parsed.data;

  const item = await getCalendarItem(userId, eventId);
  if (!item) {
    return err(
      idNotFound(
        "Calendar event",
        eventId,
        "list events via GET /api/assistant/calendar to get a valid event id",
      ),
    );
  }

  const newDate = date ?? localDatePart(item.startsAt);
  const newStartTime = startTime ?? localTimePart(item.startsAt);
  const newEndTime = endTime ?? localTimePart(item.endsAt);
  const startsAt = parseLocalDateTimeStrict(newDate, newStartTime);
  if (!startsAt.ok) return err(`Invalid start time: ${startsAt.error}`);
  const endsAt = parseLocalDateTimeStrict(newDate, newEndTime);
  if (!endsAt.ok) return err(`Invalid end time: ${endsAt.error}`);
  if (endsAt.date <= startsAt.date) {
    return err(
      `End time must be after start time (got ${newStartTime}–${newEndTime} on ${newDate})`,
    );
  }

  const changes: string[] = [];
  if (title !== undefined && title !== item.title) changes.push(`title → "${title}"`);
  if (
    startsAt.date.getTime() !== item.startsAt.getTime() ||
    endsAt.date.getTime() !== item.endsAt.getTime()
  ) {
    changes.push(`time → ${newDate} ${newStartTime}–${newEndTime}`);
  }
  if (notes !== undefined) changes.push(`notes updated`);
  if (location !== undefined) changes.push(`location → ${location || "none"}`);
  if (changes.length === 0) {
    return err(
      "No changes specified — pass at least one of: title, date, startTime, endTime, notes, location",
    );
  }

  return {
    ok: true,
    previewText: `Update calendar event "${item.title}": ${changes.join(", ")}`,
    normalizedInput: {
      eventId,
      beforeTitle: item.title,
      title: title ?? null,
      startsAtIso: startsAt.date.toISOString(),
      endsAtIso: endsAt.date.toISOString(),
      timeChanged:
        startsAt.date.getTime() !== item.startsAt.getTime() ||
        endsAt.date.getTime() !== item.endsAt.getTime(),
      notes: notes ?? null,
      notesChanged: notes !== undefined,
      location: location ?? null,
      locationChanged: location !== undefined,
    },
    warnings: [],
  };
}

export async function previewDeleteCalendarEvent(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = DeleteCalendarEventInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { eventId } = parsed.data;

  const item = await getCalendarItem(userId, eventId);
  if (!item) {
    return err(
      idNotFound(
        "Calendar event",
        eventId,
        "list events via GET /api/assistant/calendar to get a valid event id",
      ),
    );
  }

  return {
    ok: true,
    previewText:
      `Delete calendar event "${item.title}" ` +
      `on ${localDatePart(item.startsAt)} ` +
      `${localTimePart(item.startsAt)}–${localTimePart(item.endsAt)}` +
      `\nThis permanently deletes the event. This cannot be undone.`,
    normalizedInput: { eventId, beforeTitle: item.title },
    warnings: [],
  };
}

export async function executeCreateCalendarBlock(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const item = await createCalendarItem(userId, {
    title: String(n.title),
    startsAt: new Date(String(n.startsAtIso)),
    endsAt: new Date(String(n.endsAtIso)),
    notes: n.notes ? String(n.notes) : null,
    location: n.location ? String(n.location) : null,
    kind: "block",
    // A project block: time logged in it counts toward the project.
    ...(typeof n.projectId === "string" && n.projectId
      ? { sourceTool: "project", sourceRefId: n.projectId }
      : {}),
  });
  return {
    ok: true,
    recordId: item.id,
    recordType: "CalendarItem",
    summary: `Created calendar block "${item.title}"`,
  };
}

export async function executeUpdateCalendarEvent(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const patch: {
    title?: string;
    startsAt?: Date;
    endsAt?: Date;
    notes?: string | null;
    location?: string | null;
  } = {};
  if (n.title) patch.title = String(n.title);
  if (n.timeChanged) {
    patch.startsAt = new Date(String(n.startsAtIso));
    patch.endsAt = new Date(String(n.endsAtIso));
  }
  if (n.notesChanged) patch.notes = n.notes ? String(n.notes) : null;
  if (n.locationChanged) patch.location = n.location ? String(n.location) : null;

  const updated = await updateCalendarItem(userId, String(n.eventId), patch);
  if (!updated) return err2(`Calendar event "${n.eventId}" not found`);
  return {
    ok: true,
    recordId: updated.id,
    recordType: "CalendarItem",
    summary: `Updated calendar event "${updated.title}"`,
  };
}

export async function executeDeleteCalendarEvent(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await deleteCalendarItem(userId, String(n.eventId));
  return {
    ok: true,
    recordId: String(n.eventId),
    recordType: "CalendarItem",
    summary: `Deleted calendar event "${n.beforeTitle}"`,
  };
}

// ── Person resolver ───────────────────────────────────────────────────────

export async function previewLockDayPlan(
  _userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = LockDayPlanInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const date = parsed.data.date ?? localDatePart(new Date());
  const day = parseLocalDateTimeStrict(date, "12:00");
  if (!day.ok) return err(`Invalid date: ${day.error}`);
  return {
    ok: true,
    previewText: `Lock the plan for ${date}: moved blocks keep their original times`,
    normalizedInput: { date, dayIso: day.date.toISOString() },
    warnings: [],
  };
}

export async function executeLockDayPlan(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const key = await lockDayPlan(userId, new Date(String(n.dayIso)));
  return {
    ok: true,
    recordId: key,
    recordType: "DayPlanLock",
    summary: `Locked the plan for ${key}`,
  };
}

function tomorrowDatePart(now: Date): string {
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDatePart(tomorrow);
}

export async function previewDraftDayFromTemplate(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = DraftDayFromTemplateInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const date = parsed.data.date ?? tomorrowDatePart(new Date());
  const day = parseLocalDateTimeStrict(date, "12:00");
  if (!day.ok) return err(`Invalid date: ${day.error}`);
  const draft = await getDayDraft(userId, day.date);
  if (draft.away) return err(`${date} is a trip day, so the usual day is not drafted.`);
  const learning = templateLearningLine(draft.template);
  if (draft.blocks.length === 0) {
    return err(
      learning ??
        (leftOutLine(draft.leftOut) ?? `Every usual block is already on ${date}. Nothing to draft.`),
    );
  }
  const lines = draft.blocks.map(
    (block) =>
      `${localTimePart(block.startsAt)}–${localTimePart(block.endsAt)} ${block.title} (${draftLengthLabel(block)}${block.shifted ? ", pushed later" : ""})`,
  );
  return {
    ok: true,
    previewText: `Draft ${draft.blocks.length} usual blocks on ${date} as tentative:\n${lines.join("\n")}`,
    normalizedInput: { date, dayIso: day.date.toISOString() },
    warnings: draft.leftOut.length > 0 ? [leftOutLine(draft.leftOut)!] : [],
  };
}

export async function executeDraftDayFromTemplate(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const result = await draftDayFromTemplate(userId, new Date(String(n.dayIso)));
  return {
    ok: true,
    recordId: result.day,
    recordType: "DayDraft",
    summary: `Drafted ${result.created.length} blocks on ${result.day} from your usual day`,
  };
}

// ── plan_days ──────────────────────────────────────────────────────────────

const builtDayDetails = (day: BuiltDay) => ({
  day: day.day,
  quiet: day.quiet,
  alreadyPlanned: day.planned,
  blocks: day.rows
    .filter((row) => row.picked)
    .map((row) => ({
      title: row.title,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      why: row.why,
    })),
  notAdded: [
    ...day.rows.filter((row) => !row.picked).map((row) => `${row.title}: ${row.why}`),
    ...day.leftOut,
  ],
  notes: day.notes,
});

export async function previewPlanDays(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = PlanDaysInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const now = new Date();
  const date = parsed.data.date ?? tomorrowDatePart(now);
  const day = parseLocalDateTimeStrict(date, "12:00");
  if (!day.ok) return err(`Invalid date: ${day.error}`);
  if (date < localDatePart(now)) return err(`${date} is in the past. Nothing to plan.`);
  const days = parsed.data.days ?? 1;
  const built = await buildDays(userId, day.date, { days, now, skipPlanned: true });
  const lines = built.map((plan) => {
    const rows = plan.rows.filter((row) => row.picked);
    const label = `${new Date(`${plan.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })} ${plan.day}`;
    if (rows.length === 0) {
      const why = plan.planned ? "already planned" : plan.quiet ? `left alone (${plan.quiet})` : "no pattern or goals to go on yet";
      return `${label}: ${why}`;
    }
    return `${label}:\n${rows
      .map((row) => `  ${localTimePart(row.startsAt)}–${localTimePart(row.endsAt)} ${row.title} (${row.why})`)
      .join("\n")}`;
  });
  if (!built.some((plan) => plan.rows.some((row) => row.picked))) return err(`Nothing to plan. ${lines.join("; ")}`);
  return {
    ok: true,
    previewText: `${parsed.data.preview ? "Preview only. " : ""}Plan ${days === 1 ? date : `${days} days from ${date}`} by Aucosto's rules:\n${lines.join("\n")}`,
    normalizedInput: {
      date,
      dayIso: day.date.toISOString(),
      days,
      preview: parsed.data.preview === true,
      plan: built.map(builtDayDetails),
    },
    warnings: built.flatMap((plan) => plan.leftOut.map((line) => `${plan.day}: ${line}`)),
  };
}

export async function executePlanDays(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  if (n.preview === true) {
    return {
      ok: true,
      recordId: null,
      recordType: "DayPlanPreview",
      summary: "Preview only, nothing added",
      details: { plan: n.plan ?? [] },
    };
  }
  const added = await planDays(userId, new Date(String(n.dayIso)), { days: Number(n.days) || 1 });
  const blocks = added.reduce((sum, day) => sum + day.added, 0);
  return {
    ok: true,
    // One draft per day; Undo takes each of them back.
    recordId: added.map((day) => day.day).join(",") || null,
    recordType: "DayDraft",
    summary: `Planned ${added.length} ${added.length === 1 ? "day" : "days"}, ${blocks} blocks, from your week and goals`,
    details: { added, plan: n.plan ?? [] },
  };
}

// ── fit_tasks_into_day ─────────────────────────────────────────────────────

const SKIP_TEXT = {
  not_found: "not found",
  not_open: "done or waiting",
  already_planned: "already has a block that day",
} as const;

export async function previewFitTasksIntoDay(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = FitTasksIntoDayInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const now = new Date();
  const date = parsed.data.date ?? localDatePart(now);
  const day = parseLocalDateTimeStrict(date, "12:00");
  if (!day.ok) return err(`Invalid date: ${day.error}`);
  if (date < localDatePart(now)) return err(`${date} is in the past. Nothing to fit.`);
  const plan = await getTaskFitPlan(userId, day.date, now, {
    taskIds: parsed.data.taskIds,
    strict: true,
  });
  const warnings = plan.skipped.map((skip) => `Task ${skip.taskId} skipped: ${SKIP_TEXT[skip.reason]}`);
  const unplaced = plan.unplaced.map((task) => ({
    taskId: task.taskId,
    title: task.title,
    minutes: task.minutes,
    reason: task.reason,
    reasonText: unplacedReasonText(task.reason),
  }));
  if (plan.placed.length === 0) {
    const why =
      plan.candidateCount === 0
        ? parsed.data.taskIds
          ? "None of those tasks can be placed."
          : `No Today tasks without time on ${date}.`
        : `No open time on ${date} for ${plan.candidateCount} task${plan.candidateCount === 1 ? "" : "s"}.`;
    return { ...err(why), warnings };
  }
  const lines = [...plan.placed]
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map(
    (block) =>
      `${localTimePart(block.startsAt)}–${localTimePart(block.endsAt)} ${partTitle(block.title, block.part)} (${formatMinutes(block.minutes)}, ${block.source === "estimate" ? "your estimate" : block.source === "safe" ? "how long it can run" : block.source === "history" ? "usual length" : "default length"})`,
  );
  const notFit = unplaced.map((task) => `${task.title}: ${task.reasonText}`);
  const placedTasks = new Set(plan.placed.map((block) => block.taskId)).size;
  return {
    ok: true,
    previewText: `${parsed.data.preview ? "Preview only. " : ""}Fit ${placedTasks} task${placedTasks === 1 ? "" : "s"}${plan.placed.length > placedTasks ? ` (${plan.placed.length} blocks)` : ""} into ${date}:\n${lines.join("\n")}${notFit.length ? `\nDid not fit:\n${notFit.join("\n")}` : ""}`,
    normalizedInput: {
      date,
      dayIso: day.date.toISOString(),
      preview: parsed.data.preview === true,
      blocks: plan.placed.map((block) => ({
        taskId: block.taskId,
        title: block.title,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
        minutes: block.minutes,
        lengthFrom: block.source,
      })),
      unplaced,
    },
    warnings,
  };
}

export async function executeFitTasksIntoDay(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const blocks = (Array.isArray(n.blocks) ? n.blocks : []) as Array<{
    taskId: string;
    title: string;
    startsAt: string;
    endsAt: string;
  }>;
  if (n.preview === true) {
    return {
      ok: true,
      recordId: null,
      recordType: "TaskFitPreview",
      summary: `Preview only, nothing added: ${blocks.length} task${blocks.length === 1 ? "" : "s"} would fit on ${String(n.date)}`,
      details: { placed: blocks, unplaced: n.unplaced ?? [] },
    };
  }
  const result = await addTaskFitBlocks(
    userId,
    new Date(String(n.dayIso)),
    blocks.map((block) => ({
      taskId: block.taskId,
      startsAt: new Date(block.startsAt),
      endsAt: new Date(block.endsAt),
    })),
  );
  return {
    ok: true,
    recordId: result.batchId,
    recordType: "TaskFit",
    summary: `Fit ${result.created.length} Today task${result.created.length === 1 ? "" : "s"} into ${result.day}: ${result.created
      .map((block) => `${localTimePart(block.startsAt)} ${block.title}`)
      .join(", ")}`,
    details: {
      placed: result.created.map((block) => ({
        eventId: block.id,
        taskId: block.taskId,
        title: block.title,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
      })),
      unplaced: n.unplaced ?? [],
    },
  };
}

// ── shift_rest_of_day ──────────────────────────────────────────────────────

export async function previewShiftRestOfDay(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = ShiftRestOfDayInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const { day } = await getLiveDay(userId, new Date(), { formatTime: localTimePart, strict: true });
  if (day.changes.length === 0) {
    return err(
      day.atRisk[0]
        ? `Nothing to shift: no flexible blocks are ahead. ${day.atRisk[0].title} at ${localTimePart(day.atRisk[0].startsAt)} is at risk (${day.atRisk[0].lateMinutes} min).`
        : "Nothing to shift: tracked time does not show the day behind plan.",
    );
  }
  const line = liveLine(day, localTimePart);
  return {
    ok: true,
    previewText: `${parsed.data.preview ? "Preview only. " : ""}${line.headline}${line.detail ? ` ${line.detail}` : ""}\n${line.changes.join("\n")}`,
    normalizedInput: {
      preview: parsed.data.preview === true,
      behindMinutes: day.behindMinutes,
      changes: day.changes.map((change) => ({
        eventId: change.id,
        title: change.title,
        kind: change.kind,
        from: { startsAt: change.from.startsAt.toISOString(), endsAt: change.from.endsAt.toISOString() },
        to: { startsAt: change.to.startsAt.toISOString(), endsAt: change.to.endsAt.toISOString() },
      })),
    },
    warnings: [],
  };
}

export async function executeShiftRestOfDay(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  if (n.preview === true) {
    const changes = Array.isArray(n.changes) ? n.changes : [];
    return {
      ok: true,
      recordId: null,
      recordType: "DayShiftPreview",
      summary: `Preview only, nothing moved: ${changes.length} block${changes.length === 1 ? "" : "s"} would change`,
      details: { behindMinutes: n.behindMinutes ?? 0, changes },
    };
  }
  // Worked out again at execute time, so it is the day as it stands now.
  const result = await applyLiveShift(userId);
  const count = result.moved.length + result.tomorrow.length;
  return {
    ok: true,
    recordId: result.batchId,
    recordType: "DayShift",
    summary: `Shifted the rest of today (${count} block${count === 1 ? "" : "s"}): ${[
      ...result.moved.map((block) => `${localTimePart(block.startsAt)} ${block.title}`),
      ...result.tomorrow.map((block) => `${block.title} to tomorrow`),
    ].join(", ")}`,
    details: {
      moved: result.moved.map((block) => ({
        eventId: block.id,
        title: block.title,
        kind: block.kind,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
      })),
      tomorrow: result.tomorrow.map((block) => ({
        eventId: block.id,
        copyEventId: block.copyId,
        title: block.title,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
      })),
    },
  };
}

// ── join_activity_names ────────────────────────────────────────────────────

export async function previewJoinActivityNames(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = JoinActivityNamesInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { from, into, undo } = parsed.data;
  return {
    ok: true,
    previewText: undo
      ? `Give "${from}" its own history again`
      : `Treat "${from}" as the same activity as "${into}" (one shared history)`,
    normalizedInput: { from, into: into ?? null, undo: undo === true },
    warnings: [],
  };
}

export async function executeJoinActivityNames(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const from = String(n.from);
  if (n.undo === true) {
    await unjoinActivityName(userId, from);
    return { ok: true, recordId: null, recordType: "ActivityName", summary: `"${from}" has its own history again` };
  }
  try {
    const result = await joinActivityNames(userId, { from, into: String(n.into) });
    return {
      ok: true,
      recordId: null,
      recordType: "ActivityName",
      summary: `"${from}" now counts as "${result.intoLabel}": ${result.measured} counted session${result.measured === 1 ? "" : "s"}${result.needed > 0 ? `, ${result.needed} more until a usual length` : ""}`,
      details: { intoKey: result.intoKey, measured: result.measured, needed: result.needed },
    };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Could not join those names.");
  }
}
