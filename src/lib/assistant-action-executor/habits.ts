// Assistant action executor — Habit actions.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import {
  archiveHabit,
  createHabit,
  listHabits,
  logHabitProgress,
  mergeHabits,
  updateHabit,
  type HabitSummary,
} from "@/lib/services/habits";
import {
  ArchiveHabitInput,
  CreateHabitInput,
  LogHabitInput,
  MergeHabitsInput,
  SetLowDayInput,
  StartChallengeInput,
  UpdateHabitInput,
} from "./schemas";
import { streakDayKey } from "@/lib/app-streak";
import { ACCOUNTED_TITLE, currentChallenge } from "@/lib/game";
import { listChallenges, setLowDay, setLowDayStep, startChallenge, stopChallenge } from "@/lib/services/streaks";
import {
  classifyNameMatch,
  err,
  err2,
  parseLocalDateTimeStrict,
  requiredNameError,
  resolveHabitByName,
  zodErr,
} from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

export async function previewLogHabit(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = LogHabitInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { habitName, value, note, date } = parsed.data;

  let loggedAtIso: string | null = null;
  if (date) {
    // Noon keeps the entry on the intended local day whatever the DST offset.
    const at = parseLocalDateTimeStrict(date, "12:00");
    if (!at.ok) return err(at.error);
    const todayNoon = new Date();
    todayNoon.setHours(12, 0, 0, 0);
    if (at.date.getTime() > todayNoon.getTime()) return err(`"${date}" is in the future`);
    if (at.date.getTime() < todayNoon.getTime()) loggedAtIso = at.date.toISOString();
  }

  const resolved = await resolveHabitByName(userId, habitName);
  if (resolved.match.kind !== "exact") {
    return requiredNameError(resolved, {
      label: "habit",
      input: habitName,
      toCandidate: (h) => ({ id: h.id, name: h.title, bucket: h.bucket ?? "" }),
      nameOf: (h) => h.title,
      hint: "List habits via GET /api/assistant/habits.",
    });
  }

  const habit = resolved.match.match!;
  return {
    ok: true,
    previewText: `Log habit "${habit.title}"${value !== undefined ? ` (${value}x)` : ""}${loggedAtIso ? ` for ${date}` : ""}`,
    normalizedInput: {
      habitId: habit.id,
      habitTitle: habit.title,
      value: value ?? 1,
      note: note ?? null,
      loggedAtIso,
    },
    warnings: [],
  };
}

export async function previewCreateHabit(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = CreateHabitInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { title, cadence, dayPart, targetCount, goalUnit, notes, reminderTime } = parsed.data;

  const warnings: string[] = [];
  const habits = await listHabits(userId);
  if (habits.some((h) => h.title.toLowerCase() === title.trim().toLowerCase())) {
    warnings.push(`A habit named "${title.trim()}" already exists`);
  }

  const lines: string[] = [`Create habit "${title.trim()}"`];
  lines.push(`Cadence: ${cadence}${dayPart !== "anytime" ? ` · ${dayPart}` : ""}`);
  if (goalUnit !== "check" || targetCount !== undefined) {
    lines.push(`Goal: ${targetCount ?? 1} ${goalUnit}`);
  }
  if (reminderTime) lines.push(`Reminder: ${reminderTime}`);

  return {
    ok: true,
    previewText: lines.join("\n"),
    normalizedInput: {
      title: title.trim(),
      cadence,
      dayPart,
      targetCount: targetCount ?? null,
      goalUnit,
      notes: notes ?? null,
      reminderTime: reminderTime ?? null,
    },
    warnings,
  };
}

export async function executeLogHabit(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const result = await logHabitProgress(userId, String(n.habitId), {
    quantity: typeof n.value === "number" ? n.value : 1,
    notes: n.note ? String(n.note) : null,
    mode: "full",
    ...(typeof n.loggedAtIso === "string" ? { loggedAt: new Date(n.loggedAtIso) } : {}),
  });
  if (!result) return err2(`Habit "${n.habitId}" not found`);
  return {
    ok: true,
    recordId: result.id,
    recordType: "Habit",
    summary: `Logged habit "${result.title}"`,
  };
}

export async function executeCreateHabit(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const habit = await createHabit(userId, {
    title: String(n.title),
    cadence: n.cadence as "daily" | "weekdays" | "weekly" | "custom",
    dayPart: n.dayPart as "morning" | "day" | "evening" | "anytime",
    targetCount: typeof n.targetCount === "number" ? n.targetCount : undefined,
    goalUnit: n.goalUnit as "check" | "count" | "minutes",
    notes: n.notes ? String(n.notes) : null,
    reminderTime: n.reminderTime ? String(n.reminderTime) : null,
  });
  return {
    ok: true,
    recordId: habit.id,
    recordType: "Habit",
    summary: `Created habit "${habit.title}"`,
  };
}

// ── Archive / merge ───────────────────────────────────────────────────────

type HabitPick = { ok: true; habit: HabitSummary } | { ok: false; preview: PreviewResult };

/**
 * Find one habit by id or exact name among `habits`. Names follow the same
 * strict rules as log_habit: a close or ambiguous match is an error with
 * candidates, never a guess.
 */
function pickHabit(
  habits: HabitSummary[],
  ref: { name?: string; id?: string },
  label: string,
): HabitPick {
  if (ref.id) {
    const byId = habits.find((h) => h.id === ref.id);
    if (!byId) return { ok: false, preview: err(`No ${label} with id "${ref.id}"`) };
    return { ok: true, habit: byId };
  }
  const name = ref.name!.trim();
  const match = classifyNameMatch(habits, name, (h) => [h.title]);
  if (match.kind === "exact") return { ok: true, habit: match.match! };
  return {
    ok: false,
    preview: requiredNameError(
      { match, all: habits },
      {
        label,
        input: name,
        toCandidate: (h) => ({ id: h.id, name: h.title, bucket: h.bucket ?? "" }),
        nameOf: (h) => h.title,
        hint: "Pass the habit's id (from GET /api/assistant/habits?includeArchived=true) to be exact.",
      },
    ),
  };
}

function entryCount(h: HabitSummary): number | null {
  const entries = (h as { entries?: unknown }).entries;
  return Array.isArray(entries) ? entries.length : null;
}

export async function previewArchiveHabit(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = ArchiveHabitInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { habitName, habitId, reopen } = parsed.data;

  const all = await listHabits(userId, { includeArchived: true });
  // Archive looks among active habits, reopen among archived ones, so the
  // same name on an old archived copy never gets in the way.
  const pool = all.filter((h) => (reopen ? h.archivedAt !== null : h.archivedAt === null));
  const picked = pickHabit(pool, { name: habitName, id: habitId }, reopen ? "archived habit" : "habit");
  if (!picked.ok) return picked.preview;
  const habit = picked.habit;

  return {
    ok: true,
    previewText: reopen
      ? `Reopen habit "${habit.title}" (it shows on the hub and Habits again)`
      : `Archive habit "${habit.title}"\nIts history is kept; it stops showing on the hub and Habits. Undo from the hub, or archive_habit with reopen: true.`,
    normalizedInput: { habitId: habit.id, habitTitle: habit.title, reopen: Boolean(reopen) },
    warnings: [],
  };
}

export async function executeArchiveHabit(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const reopen = n.reopen === true;
  const habit = await archiveHabit(userId, String(n.habitId), !reopen);
  return {
    ok: true,
    recordId: habit.id,
    recordType: "Habit",
    summary: reopen ? `Reopened habit "${habit.title}"` : `Archived habit "${habit.title}"`,
  };
}

export async function previewUpdateHabit(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = UpdateHabitInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { habitName, habitId, title, target } = parsed.data;
  const picked = pickHabit(await listHabits(userId), { name: habitName, id: habitId }, "habit");
  if (!picked.ok) return picked.preview;
  const habit = picked.habit;
  const changes = [
    ...(title !== undefined ? [`name: "${habit.title}" to "${title}"`] : []),
    ...(target !== undefined ? [`target: ${habit.targetCount} to ${target}`] : []),
  ];
  return {
    ok: true,
    previewText: `Change habit "${habit.title}"\n${changes.join("\n")}\nIts history is kept, and past days are read against the new target.`,
    normalizedInput: {
      habitId: habit.id,
      habitTitle: habit.title,
      ...(title !== undefined ? { title } : {}),
      ...(target !== undefined ? { target } : {}),
    },
    warnings: [],
  };
}

export async function executeUpdateHabit(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const habit = await updateHabit(userId, String(n.habitId), {
    ...(typeof n.title === "string" ? { title: n.title } : {}),
    ...(typeof n.target === "number" ? { targetCount: n.target } : {}),
  });
  if (!habit) throw new Error("That habit no longer exists.");
  return { ok: true, recordId: habit.id, recordType: "Habit", summary: `Changed habit "${habit.title}"` };
}

export async function previewMergeHabits(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = MergeHabitsInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const d = parsed.data;

  const active = await listHabits(userId);
  const into = pickHabit(active, { name: d.intoHabitName, id: d.intoHabitId }, "habit to keep");
  if (!into.ok) return into.preview;
  const from = pickHabit(active, { name: d.fromHabitName, id: d.fromHabitId }, "habit to merge away");
  if (!from.ok) return from.preview;
  if (from.habit.id === into.habit.id) {
    return err(`"${from.habit.title}" is the same habit on both sides; pick two different habits`);
  }

  const warnings: string[] = [];
  if (from.habit.cadence !== into.habit.cadence || from.habit.goalUnit !== into.habit.goalUnit) {
    warnings.push(
      `"${from.habit.title}" is ${from.habit.cadenceLabel} / ${from.habit.targetLabel} but "${into.habit.title}" is ${into.habit.cadenceLabel} / ${into.habit.targetLabel}; its check-ins will count toward the kept habit's goal`,
    );
  }
  const count = entryCount(from.habit);
  const lines = [
    `Merge habit "${from.habit.title}" into "${into.habit.title}"`,
    `Move ${count === null ? "all" : count} check-in${count === 1 ? "" : "s"}, linked tasks and timed entries to "${into.habit.title}", then archive "${from.habit.title}".`,
    "Undo from the hub puts everything back.",
  ];
  return {
    ok: true,
    previewText: lines.join("\n"),
    normalizedInput: {
      fromHabitId: from.habit.id,
      fromHabitTitle: from.habit.title,
      intoHabitId: into.habit.id,
      intoHabitTitle: into.habit.title,
    },
    warnings,
  };
}

export async function executeMergeHabits(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const result = await mergeHabits(userId, String(n.fromHabitId), String(n.intoHabitId));
  const { entries, doItems, timeEntries } = result.moved;
  const parts = [`${entries} check-in${entries === 1 ? "" : "s"}`];
  if (doItems) parts.push(`${doItems} task${doItems === 1 ? "" : "s"}`);
  if (timeEntries) parts.push(`${timeEntries} time entr${timeEntries === 1 ? "y" : "ies"}`);
  return {
    ok: true,
    // The merged-away habit: undo reads its habit.merged event.
    recordId: result.from.id,
    recordType: "Habit",
    summary: `Merged habit "${result.from.title}" into "${result.into.title}" (moved ${parts.join(", ")})`,
  };
}

// ── start_challenge ────────────────────────────────────────────────────────

export async function previewStartChallenge(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = StartChallengeInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { habitName, accountedFor, target, stop } = parsed.data;
  const running = currentChallenge(await listChallenges(userId, new Date()), new Date());
  if (stop) {
    if (!running) return err("No challenge is running.");
    return {
      ok: true,
      previewText: `Stop the challenge "${running.title}"`,
      normalizedInput: { stop: true, id: running.id },
      warnings: [],
    };
  }
  const days = target ?? 7;
  let habit: { id: string; title: string } | null = null;
  if (habitName) {
    const resolved = await resolveHabitByName(userId, habitName);
    if (resolved.match.kind !== "exact") {
      return requiredNameError(resolved, {
        label: "habit",
        input: habitName,
        toCandidate: (h) => ({ id: h.id, name: h.title, bucket: h.bucket ?? "" }),
        nameOf: (h) => h.title,
        hint: "List habits via GET /api/assistant/habits.",
      });
    }
    habit = { id: resolved.match.match!.id, title: resolved.match.match!.title };
  }
  const title = habit?.title ?? (accountedFor ? ACCOUNTED_TITLE : "Show up in Aucosto");
  return {
    ok: true,
    previewText: `Start a 7-day challenge: ${title}, ${days === 7 ? "every day" : `${days} of 7 days`}`,
    normalizedInput: {
      stop: false,
      kind: habit ? "habit" : accountedFor ? "accounted" : "app",
      habitId: habit?.id ?? null,
      title,
      target: days,
    },
    warnings: running ? [`Replaces the running challenge "${running.title}"`] : [],
  };
}

export async function executeStartChallenge(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  try {
    if (n.stop === true) {
      await stopChallenge(userId, String(n.id));
      return { ok: true, recordId: String(n.id), recordType: "Challenge", summary: "Challenge stopped" };
    }
    const challenge = await startChallenge(userId, {
      kind: n.kind === "habit" || n.kind === "accounted" ? n.kind : "app",
      habitId: typeof n.habitId === "string" ? n.habitId : null,
      title: String(n.title),
      target: Number(n.target),
    });
    return {
      ok: true,
      recordId: challenge.id,
      recordType: "Challenge",
      summary: `Challenge started: ${challenge.title}, ${challenge.target} of 7 days, ends ${challenge.endDay}`,
      details: { startDay: challenge.startDay, endDay: challenge.endDay, target: challenge.target },
    };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Could not start the challenge.");
  }
}

// ── set_low_day ────────────────────────────────────────────────────────────

export async function previewSetLowDay(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetLowDayInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { on, step, done } = parsed.data;
  const day = streakDayKey(new Date());
  const parts: string[] = [];
  if (on !== undefined) parts.push(on ? `Make today (${day}) a low day` : `Switch today (${day}) back to a full day`);
  if (step) parts.push(`${done === false ? "Untick" : "Tick"} the low-day step "${step}"`);
  return {
    ok: true,
    previewText: parts.join("; "),
    normalizedInput: { day, on: on ?? null, step: step ?? null, done: done ?? true },
    warnings: [],
  };
}

export async function executeSetLowDay(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  try {
    const day = String(n.day);
    if (typeof n.on === "boolean") await setLowDay(userId, day, n.on);
    if (typeof n.step === "string") await setLowDayStep(userId, day, n.step, n.done !== false);
    return {
      ok: true,
      recordId: day,
      recordType: "LowDay",
      summary:
        typeof n.on === "boolean"
          ? n.on
            ? "Today is a low day"
            : "Today is a full day again"
          : `Low-day step ${String(n.step)} ${n.done === false ? "unticked" : "ticked"}`,
    };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Could not switch the day.");
  }
}
