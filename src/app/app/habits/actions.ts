"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HABIT_CADENCES, HABIT_DAY_PARTS, HABIT_GOAL_UNITS, serializeHabitDays } from "@/lib/habits";
import { createCalendarItem } from "@/lib/services/calendar";
import { createDoItem } from "@/lib/services/do";
import {
  archiveHabit,
  createHabit,
  deleteHabit,
  listHabits,
  logHabitProgress,
  removeHabitEntryAt,
  removeTodayHabitEntries,
  startTimerForHabit,
  updateHabit,
  setHabitPreference,
  HabitPreferencesUnavailableError,
} from "@/lib/services/habits";
import { findHabitTemplate, templateTitle } from "@/lib/habit-templates";
import { isHealthMetric } from "@/lib/health-habits";
import { applyHabitTrim, snoozeHabitTrim, undoHabitTrim } from "@/lib/services/habits/trim";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { windowFromFormData } from "@/lib/wall-clock";

const cadenceEnum = z.enum(HABIT_CADENCES);
const dayPartEnum = z.enum(HABIT_DAY_PARTS);
const goalUnitEnum = z.enum(HABIT_GOAL_UNITS);

const habitSchema = z.object({
  title: z.string().trim().min(1, "Habit title is required").max(200),
  bucket: z.string().trim().max(80).nullable(),
  notes: z.string().trim().max(600).nullable(),
  fallbackTitle: z.string().trim().max(200).nullable(),
  rescuePrompt: z.string().trim().max(280).nullable(),
  dayPart: dayPartEnum.default("anytime"),
  cadence: cadenceEnum.default("daily"),
  targetCount: z.coerce.number().int().positive().max(500).default(1),
  goalUnit: goalUnitEnum.default("check"),
  defaultDurationMinutes: z.coerce.number().int().positive().max(24 * 60).nullable(),
  reminderTime: z.string().trim().max(10).nullable(),
  windowStart: z.string().trim().max(10).nullable(),
  windowEnd: z.string().trim().max(10).nullable(),
  daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).default([]),
});

function revalidateHabits() {
  revalidatePath("/app");
  revalidatePath("/app/habits");
  revalidatePath("/app/calendar");
  revalidatePath("/app/time");
}

function nullableString(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value.length > 0 ? value : null;
}

function nullableNumber(formData: FormData, key: string) {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export type HabitState = { error?: string } | undefined;
export type HabitLogState = { error?: string } | undefined;
export type HabitScheduleState = { error?: string } | undefined;

export async function createHabitAction(
  _prev: HabitState,
  formData: FormData,
): Promise<HabitState> {
  const userId = await resolveActiveUserId();
  const parsed = habitSchema.safeParse({
    title: formData.get("title") ?? "",
    bucket: nullableString(formData, "bucket"),
    notes: nullableString(formData, "notes"),
    fallbackTitle: nullableString(formData, "fallbackTitle"),
    rescuePrompt: nullableString(formData, "rescuePrompt"),
    dayPart: formData.get("dayPart") ?? "anytime",
    cadence: formData.get("cadence") ?? "daily",
    targetCount: formData.get("targetCount") ?? "1",
    goalUnit: formData.get("goalUnit") ?? "check",
    defaultDurationMinutes: nullableNumber(formData, "defaultDurationMinutes"),
    reminderTime: nullableString(formData, "reminderTime"),
    windowStart: nullableString(formData, "windowStart"),
    windowEnd: nullableString(formData, "windowEnd"),
    daysOfWeek: formData.getAll("daysOfWeek"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid habit." };
  }

  await createHabit(userId, {
    ...parsed.data,
    daysOfWeek: serializeHabitDays(parsed.data.daysOfWeek),
  });
  revalidateHabits();
}

export async function updateHabitAction(
  _prev: HabitState,
  formData: FormData,
): Promise<HabitState> {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const parsed = habitSchema.safeParse({
    title: formData.get("title") ?? "",
    bucket: nullableString(formData, "bucket"),
    notes: nullableString(formData, "notes"),
    fallbackTitle: nullableString(formData, "fallbackTitle"),
    rescuePrompt: nullableString(formData, "rescuePrompt"),
    dayPart: formData.get("dayPart") ?? "anytime",
    cadence: formData.get("cadence") ?? "daily",
    targetCount: formData.get("targetCount") ?? "1",
    goalUnit: formData.get("goalUnit") ?? "check",
    defaultDurationMinutes: nullableNumber(formData, "defaultDurationMinutes"),
    reminderTime: nullableString(formData, "reminderTime"),
    windowStart: nullableString(formData, "windowStart"),
    windowEnd: nullableString(formData, "windowEnd"),
    daysOfWeek: formData.getAll("daysOfWeek"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid habit." };
  }
  const updated = await updateHabit(userId, id, {
    ...parsed.data,
    daysOfWeek: serializeHabitDays(parsed.data.daysOfWeek),
  });
  if (!updated) {
    return { error: "Habit not found." };
  }
  const prefError = await savePreferencesFromForm(userId, id, formData);
  revalidateHabits();
  return prefError ? { error: prefError } : undefined;
}

/** Focus / Apple Health / cue fields from the edit form (HabitPreference). */
async function savePreferencesFromForm(
  userId: string,
  habitId: string,
  formData: FormData,
): Promise<string | null> {
  if (!formData.has("focus") && !formData.has("healthMetric") && !formData.has("cue")) return null;
  const focusRaw = String(formData.get("focus") ?? "");
  const metricRaw = String(formData.get("healthMetric") ?? "");
  const cue = String(formData.get("cue") ?? "").trim();
  const focus = focusRaw === "focus" || focusRaw === "later" ? focusRaw : null;
  const healthMetric = isHealthMetric(metricRaw) ? metricRaw : null;
  try {
    await setHabitPreference(userId, habitId, { focus, healthMetric, cue: cue || null });
    return null;
  } catch (error) {
    if (error instanceof HabitPreferencesUnavailableError) {
      // Nothing chosen → nothing lost; otherwise say what's missing.
      return focus || healthMetric || cue ? error.message : null;
    }
    throw error;
  }
}

/** One-tap Focus/Later from the habits page. */
export async function setHabitFocusAction(
  habitId: string,
  focus: "focus" | "later" | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const userId = await resolveActiveUserId();
  try {
    await setHabitPreference(userId, habitId, { focus });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save." };
  }
  revalidateHabits();
  return { ok: true };
}

export async function logHabitAction(
  _prev: HabitLogState,
  formData: FormData,
): Promise<HabitLogState> {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const quantity = Number(formData.get("quantity") ?? "1");
  const notes = nullableString(formData, "notes");
  const modeRaw = String(formData.get("mode") ?? "full");
  const mode = modeRaw === "fallback" || modeRaw === "recovery" ? modeRaw : "full";
  await logHabitProgress(userId, id, {
    quantity: Number.isFinite(quantity) && quantity >= 0 ? quantity : mode === "full" ? 1 : 0,
    notes,
    mode,
  });
  revalidateHabits();
  return undefined;
}

export async function salvageHabitAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const modeRaw = String(formData.get("mode") ?? "fallback");
  const mode = modeRaw === "recovery" ? "recovery" : "fallback";
  const notes = nullableString(formData, "notes");
  await logHabitProgress(userId, id, {
    quantity: 0,
    notes,
    mode,
  });
  revalidateHabits();
}

export async function archiveHabitAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const archived = String(formData.get("archived") ?? "true") === "true";
  await archiveHabit(userId, id, archived);
  revalidateHabits();
}

export async function deleteHabitAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  await deleteHabit(userId, id);
  revalidateHabits();
}

export async function startHabitTimerAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  await startTimerForHabit(userId, id);
  revalidateHabits();
}

export async function createDoFromHabitAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const habitId = String(formData.get("habitId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const bucket = nullableString(formData, "bucket");
  const estimatedMinutes = nullableNumber(formData, "estimatedMinutes");
  await createDoItem(userId, {
    title,
    bucket,
    habitId: habitId || null,
    lane: "today",
    status: "ready",
    estimatedMinutes,
    notes: "Created from Habits.",
  });
  revalidateHabits();
  revalidatePath("/app/do");
}

export async function scheduleHabitAction(
  _prev: HabitScheduleState,
  formData: FormData,
): Promise<HabitScheduleState> {
  const userId = await resolveActiveUserId();
  const habitId = String(formData.get("habitId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const window = windowFromFormData(formData);
  if (!window) {
    return { error: "Date and time are required." };
  }
  await createCalendarItem(userId, {
    title,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    kind: "block",
    status: "confirmed",
    sourceTool: habitId ? "habit" : null,
    sourceRefId: habitId || null,
  });
  revalidateHabits();
  return undefined;
}

export async function quickLogHabitFromDoAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const habits = await listHabits(userId, { includeArchived: true });
  const habit = habits.find((item) => item.id === id && !item.archivedAt);
  if (!habit) return;

  const remaining =
    habit.cadence === "weekly"
      ? Math.max(1, habit.targetCount - habit.progressThisWeek)
      : Math.max(1, habit.targetCount - habit.progressToday);

  await logHabitProgress(userId, id, {
    quantity: habit.goalUnit === "minutes" ? Math.max(5, remaining) : remaining,
    notes: "Quick-completed from Do List.",
    mode: "full",
  });

  revalidateHabits();
  revalidatePath("/app/do");
}

// ── One-tap flows (templates + quick logging) ─────────────────────

export async function addHabitFromTemplateAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const key = String(formData.get("templateKey") ?? "").trim();
  const template = findHabitTemplate(key);
  if (!template) return;

  // Skip if an identical habit already exists (idempotent one-tap add).
  const existing = await listHabits(userId, { includeArchived: true });
  const title = templateTitle(template);
  if (existing.some((habit) => habit.title === title)) return;

  await createHabit(userId, {
    title,
    bucket: template.bucket,
    notes: template.description,
    fallbackTitle: template.fallbackTitle ?? null,
    rescuePrompt: null,
    dayPart: template.dayPart,
    cadence: template.cadence,
    targetCount: template.targetCount,
    goalUnit: template.goalUnit,
    defaultDurationMinutes: template.defaultDurationMinutes,
    reminderTime: null,
    daysOfWeek: "",
  });
  revalidateHabits();
}

// One tap from the card: check habits complete, count habits add +1,
// minutes habits log the remaining target. No modal in the way.
// Returns when it was logged, so the card can take back just that tap.
export async function quickLogHabitAction(formData: FormData): Promise<{ loggedAt: string } | undefined> {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  const quantityRaw = Number(formData.get("quantity") ?? "");
  const habits = await listHabits(userId, { includeArchived: false });
  const habit = habits.find((item) => item.id === id);
  if (!habit) return;

  const remaining =
    habit.cadence === "weekly"
      ? Math.max(1, habit.targetCount - habit.progressThisWeek)
      : Math.max(1, habit.targetCount - habit.progressToday);
  const quantity =
    Number.isFinite(quantityRaw) && quantityRaw > 0
      ? quantityRaw
      : habit.goalUnit === "count"
        ? 1
        : remaining;

  const loggedAt = new Date();
  await logHabitProgress(userId, id, { quantity, notes: null, mode: "full", loggedAt });
  revalidateHabits();
  return { loggedAt: loggedAt.toISOString() };
}

/** One tap on Today's green-day strip, for today or yesterday. Answers in the shape useSave wants. */
export async function tickHabitAction(
  id: string,
  day: "today" | "yesterday" = "today",
): Promise<{ ok: true; loggedAt: string } | { ok: false; error: string }> {
  try {
    if (day === "yesterday") {
      const userId = await resolveActiveUserId();
      const habit = (await listHabits(userId)).find((item) => item.id === id);
      if (!habit) return { ok: false, error: "That habit isn't on your list any more." };
      const loggedAt = new Date();
      loggedAt.setDate(loggedAt.getDate() - 1);
      loggedAt.setHours(12, 0, 0, 0);
      await logHabitProgress(userId, id, { quantity: habit.targetCount, notes: null, mode: "full", loggedAt });
      revalidateHabits();
      return { ok: true, loggedAt: loggedAt.toISOString() };
    }
    const formData = new FormData();
    formData.set("id", id);
    const saved = await quickLogHabitAction(formData);
    return saved ? { ok: true, loggedAt: saved.loggedAt } : { ok: false, error: "That habit isn't on your list any more." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save." };
  }
}

/** Undo one tap from the card: only that log goes, earlier ones today stay. */
export async function undoQuickLogHabitAction(input: { id: string; loggedAt: string }) {
  const userId = await resolveActiveUserId();
  const loggedAt = new Date(input.loggedAt);
  if (!input.id || Number.isNaN(loggedAt.getTime())) return;
  await removeHabitEntryAt(userId, input.id, loggedAt, null);
  revalidateHabits();
}

// One-tap "done" from the floating Picture-in-Picture widget. Mirrors
// quickLogHabitAction's logic but takes a plain id (the PiP widget calls it as
// a function, not through a <form>). Idempotent-ish: a habit already complete
// just logs its remaining (>=1) again, which the service tolerates.
export async function logHabitDone(id: string) {
  const userId = await resolveActiveUserId();
  if (!id) return;
  const habits = await listHabits(userId, { includeArchived: false });
  const habit = habits.find((item) => item.id === id);
  if (!habit) return;

  const remaining =
    habit.cadence === "weekly"
      ? Math.max(1, habit.targetCount - habit.progressThisWeek)
      : Math.max(1, habit.targetCount - habit.progressToday);
  const quantity = habit.goalUnit === "count" ? 1 : remaining;

  await logHabitProgress(userId, id, { quantity, notes: null, mode: "full" });
  revalidateHabits();
}

// Undo today's log — clears today's entries so the habit can be re-logged
// cleanly (fix a wrong count, remove an accidental tap, or just take it back).
export async function undoTodayHabitLogAction(formData: FormData) {
  const userId = await resolveActiveUserId();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await removeTodayHabitEntries(userId, id);
  revalidateHabits();
}

/** Save the focus picker: chosen habits become Focus, the rest Later. */
export async function saveFocusPicksAction(
  focusIds: string[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const userId = await resolveActiveUserId();
  const parsed = z.array(z.string().min(1).max(64)).max(12).safeParse(focusIds);
  if (!parsed.success) return { ok: false, error: "Pick up to 12 habits." };
  const chosen = new Set(parsed.data);
  try {
    const habits = await listHabits(userId);
    for (const habit of habits) {
      await setHabitPreference(userId, habit.id, { focus: chosen.has(habit.id) ? "focus" : "later" });
    }
  } catch (error) {
    if (error instanceof HabitPreferencesUnavailableError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: error instanceof Error ? error.message : "Could not save." };
  }
  revalidateHabits();
  return { ok: true };
}

/** Habit trim: keep the picked habits, archive the rest (one Undo for the batch). */
export async function applyHabitTrimAction(
  keepIds: string[],
): Promise<{ ok: true; archived: number } | { ok: false; error: string }> {
  const userId = await resolveActiveUserId();
  const parsed = z.array(z.string().min(1).max(64)).min(1).max(50).safeParse(keepIds);
  if (!parsed.success) return { ok: false, error: "Keep at least one habit." };
  try {
    const { archived } = await applyHabitTrim(userId, parsed.data);
    revalidateHabits();
    return { ok: true, archived };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not trim the list." };
  }
}

export async function undoHabitTrimAction(
  eventId: string,
): Promise<{ ok: true; restored: number } | { ok: false; error: string }> {
  const userId = await resolveActiveUserId();
  const parsed = z.string().min(1).max(100).safeParse(eventId);
  if (!parsed.success) return { ok: false, error: "Nothing to undo." };
  try {
    const restored = await undoHabitTrim(userId, parsed.data);
    revalidateHabits();
    return { ok: true, restored };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not bring them back." };
  }
}

export async function snoozeHabitTrimAction(): Promise<{ ok: true }> {
  const userId = await resolveActiveUserId();
  await snoozeHabitTrim(userId);
  revalidateHabits();
  return { ok: true };
}
