// Which habit a tracked entry was, by name: "Meditate (in bed)" is Meditate,
// "Wash face + weigh-in" did the Weigh-in. So a habit ticks itself from time
// that is already logged instead of asking for the same thing twice.
//
// Strict on purpose: the whole name (or a whole part of a "this + that" name)
// has to be the habit. "Call with Troy" is not "Call friends".
//
// Pure: no DB. Tested in tests/habit-match.test.ts.

import { nameTokens } from "@/lib/activity-names";

export type MatchableHabit = {
  id: string;
  title: string;
  cadence: string;
  goalUnit: string;
  targetCount: number;
};

export type HabitMatch = {
  habitId: string;
  /** The entry is only this habit, so all of its minutes are too. */
  whole: boolean;
};

/** Words that only say when or how, never what. */
const WHEN = new Set(["morning", "evening", "night", "nightly", "daily", "quick", "session", "time", "some"]);

function nameKey(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return [...nameTokens(words)]
    .filter((word) => !WHEN.has(word))
    .sort()
    .join(" ");
}

/** "Wash face + weigh-in" -> ["Wash face", "weigh-in"]. A ":" or " - " tail is detail, not another thing. */
function nameParts(label: string): string[] {
  const head = label.replace(/\([^)]*\)/g, " ").split(/:|\s[-\u2013\u2014]\s/)[0]!;
  return head
    .split(/\s*(?:\+|&|,|\/|\band\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The habits an entry's name says were done. Counted habits (16 glasses,
 * 10,000 steps) never match: one entry says nothing about the count. Two
 * habits with the same name match nothing.
 */
export function matchHabits(label: string, habits: MatchableHabit[]): HabitMatch[] {
  const byKey = new Map<string, MatchableHabit | null>();
  for (const habit of habits) {
    if (habit.goalUnit !== "minutes" && habit.targetCount > 1) continue;
    const key = nameKey(habit.title);
    if (!key) continue;
    byKey.set(key, byKey.has(key) ? null : habit);
  }
  const parts = nameParts(label);
  const out = new Map<string, HabitMatch>();
  const head = byKey.get(nameKey(parts.join(" ")));
  if (head) return [{ habitId: head.id, whole: true }];
  for (const part of parts) {
    const habit = byKey.get(nameKey(part));
    // Shared time can't say how many of its minutes were the habit's.
    if (habit && habit.goalUnit !== "minutes") out.set(habit.id, { habitId: habit.id, whole: parts.length === 1 });
  }
  return [...out.values()];
}

/** The local day (or Monday week, for a weekly habit) a finish time belongs to. */
export function habitWindow(cadence: string, at: Date): { from: Date; to: Date } {
  const from = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  if (cadence === "weekly") from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  const to = new Date(from);
  to.setDate(to.getDate() + (cadence === "weekly" ? 7 : 1));
  return { from, to };
}
