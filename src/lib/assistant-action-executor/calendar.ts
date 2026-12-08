// Assistant action executor — Calendar actions.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { createCalendarItem, getCalendarItem, updateCalendarItem, deleteCalendarItem, lockDayPlan } from "@/lib/services/calendar";
import { draftLengthLabel, templateLearningLine } from "@/lib/day-template";
import { draftDayFromTemplate, getDayDraft } from "@/lib/services/day-draft";
import { CreateCalendarBlockInput, DeleteCalendarEventInput, DraftDayFromTemplateInput, LockDayPlanInput, UpdateCalendarEventInput } from "./schemas";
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
  const { title, date, startTime, endTime, notes, projectName } = parsed.data;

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
  const learning = templateLearningLine(draft.template);
  if (draft.blocks.length === 0) {
    return err(
      learning ??
        `Every usual block is already on ${date}. Nothing to draft.`,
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
    warnings: [],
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
