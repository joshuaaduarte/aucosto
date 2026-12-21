// Applies the habit trim (src/lib/habit-trim.ts): archive everything but the
// kept habits, link kept ones to their Apple Health measure where the name
// points at one, and record ONE `habit.trimmed` event so Undo can bring the
// whole batch back. Event log only; no schema change.

import "server-only";

import { requireCan } from "@/lib/auth/can";
import {
  HABIT_TRIMMED_EVENT,
  HABIT_TRIM_SNOOZED_EVENT,
  HABIT_TRIM_UNDONE_EVENT,
  TRIM_NOTICE_DAYS,
  TRIM_QUIET_DAYS,
  autoSourceFor,
  planHabitTrim,
  trimmedIdsFromMeta,
  type TrimPlan,
} from "@/lib/habit-trim";
import { listEventsForRefs, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { archiveHabit } from "./mutations";
import { setHabitPreference } from "./preferences";
import { listHabits } from "./reads";

const DAY_MS = 86_400_000;

export type TrimNotice = { eventId: string; titles: string[] };
export type TrimState = { offer: TrimPlan | null; notice: TrimNotice | null };

/**
 * What the Habits page shows: the offer (long list, not asked or trimmed in
 * the last month) or the latest trim's Undo line. Cosmetic: empty on failure.
 */
export async function loadHabitTrim(userId: string, now: Date = new Date()): Promise<TrimState> {
  requireCan(userId, "habit", "read");
  try {
    const quietSince = new Date(now.getTime() - TRIM_QUIET_DAYS * DAY_MS);
    const [habits, trims, snoozes] = await Promise.all([
      listHabits(userId, { includeArchived: true }),
      listEventsOfTypeSince(userId, HABIT_TRIMMED_EVENT, quietSince, { limit: 1 }),
      listEventsOfTypeSince(userId, HABIT_TRIM_SNOOZED_EVENT, quietSince, { limit: 1 }),
    ]);
    const latest = trims[0] ?? null;
    let notice: TrimNotice | null = null;
    let undone = false;
    if (latest) {
      undone = (await listEventsForRefs(userId, HABIT_TRIM_UNDONE_EVENT, [latest.id])).length > 0;
      const fresh = now.getTime() - latest.at.getTime() <= TRIM_NOTICE_DAYS * DAY_MS;
      if (!undone && fresh) {
        const ids = new Set(trimmedIdsFromMeta(latest.meta));
        const titles = habits.filter((habit) => ids.has(habit.id) && habit.archivedAt).map((habit) => habit.title);
        if (titles.length > 0) notice = { eventId: latest.id, titles };
      }
    }
    const quiet = snoozes.length > 0 || (latest !== null && !undone);
    const offer = quiet ? null : planHabitTrim(habits.filter((habit) => !habit.archivedAt));
    return { offer, notice };
  } catch (error) {
    console.error("[habits] loadHabitTrim failed", error);
    return { offer: null, notice: null };
  }
}

/** Keep these habits, archive every other active one. Returns how many were archived. */
export async function applyHabitTrim(
  userId: string,
  keepIds: string[],
): Promise<{ archived: number; linked: number }> {
  requireCan(userId, "habit", "write");
  const keep = new Set(keepIds);
  const active = await listHabits(userId);
  if (!active.some((habit) => keep.has(habit.id))) throw new Error("Keep at least one habit.");
  const archivedIds: string[] = [];
  for (const habit of active) {
    if (keep.has(habit.id)) continue;
    await archiveHabit(userId, habit.id, true);
    archivedIds.push(habit.id);
  }
  // Link kept habits to the Apple Health measure their name points at.
  // Best effort: the settings table may not exist yet.
  const linked: Array<{ id: string; metric: string }> = [];
  for (const habit of active) {
    if (!keep.has(habit.id) || habit.healthMetric) continue;
    const source = autoSourceFor(habit.title);
    if (!source) continue;
    try {
      await setHabitPreference(userId, habit.id, { healthMetric: source.metric });
      linked.push({ id: habit.id, metric: source.metric });
    } catch {
      break;
    }
  }
  if (archivedIds.length > 0 || linked.length > 0) {
    await recordEvent({ userId, tool: "habit", type: HABIT_TRIMMED_EVENT, meta: { archivedIds, linked } });
  }
  return { archived: archivedIds.length, linked: linked.length };
}

/** Bring a trim's habits back (links to Apple Health made by the trim are removed too). */
export async function undoHabitTrim(userId: string, eventId: string): Promise<number> {
  requireCan(userId, "habit", "write");
  const since = new Date(Date.now() - 60 * DAY_MS);
  const event = (await listEventsOfTypeSince(userId, HABIT_TRIMMED_EVENT, since, { limit: 50 })).find(
    (row) => row.id === eventId,
  );
  if (!event) throw new Error("That trim is too old to undo.");
  const ids = new Set(trimmedIdsFromMeta(event.meta));
  const archived = (await listHabits(userId, { includeArchived: true })).filter(
    (habit) => ids.has(habit.id) && habit.archivedAt,
  );
  for (const habit of archived) await archiveHabit(userId, habit.id, false);
  const linked = (event.meta as Record<string, unknown> | null)?.linked;
  if (Array.isArray(linked)) {
    for (const row of linked) {
      const id = row && typeof row === "object" ? (row as Record<string, unknown>).id : null;
      if (typeof id !== "string") continue;
      try {
        await setHabitPreference(userId, id, { healthMetric: null });
      } catch {
        break;
      }
    }
  }
  await recordEvent({
    userId,
    tool: "habit",
    type: HABIT_TRIM_UNDONE_EVENT,
    refId: eventId,
    meta: { restored: archived.length },
  });
  return archived.length;
}

/** "Not now": keep the offer away for a month. */
export async function snoozeHabitTrim(userId: string): Promise<void> {
  requireCan(userId, "habit", "write");
  await recordEvent({ userId, tool: "habit", type: HABIT_TRIM_SNOOZED_EVENT });
}
