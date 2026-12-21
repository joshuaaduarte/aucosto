// Pure helpers for the daily reflection tool — rating scales, mood palette,
// local day keys, and the context-snapshot shape. No DB access; importable
// from client and server. Tested in tests/reflect.test.ts.

export type ReflectionRatingField =
  | "mood"
  | "energyLevel"
  | "productivityRating"
  | "dayRating";

export type RatingStep = {
  value: 1 | 2 | 3 | 4 | 5;
  emoji: string;
  label: string;
  color: string;
};

/** Emoji-anchored 1–5 mood scale; colors run red → emerald. */
export const MOOD_SCALE: RatingStep[] = [
  { value: 1, emoji: "😞", label: "Rough", color: "#ef4444" },
  { value: 2, emoji: "😐", label: "Meh", color: "#f97316" },
  { value: 3, emoji: "🙂", label: "Fine", color: "#eab308" },
  { value: 4, emoji: "😀", label: "Good", color: "#84cc16" },
  { value: 5, emoji: "🤩", label: "Great", color: "#10b981" },
];

export const RATING_FIELDS: Array<{
  field: ReflectionRatingField;
  label: string;
  question: string;
}> = [
  { field: "mood", label: "Mood", question: "How did the day feel?" },
  { field: "energyLevel", label: "Energy", question: "How was your energy?" },
  {
    field: "productivityRating",
    label: "Productivity",
    question: "How productive were you?",
  },
  { field: "dayRating", label: "Overall", question: "Rate the day overall." },
];

/**
 * True when someone actually rated the day. An agent's note-only save leaves
 * a row with null ratings; that still needs the person's own check-in, so
 * the badge, nudges and streak only count rated days.
 */
export function isRatedReflection(
  reflection: { mood: number | null } | null | undefined,
): boolean {
  return reflection != null && reflection.mood !== null;
}

export function moodColor(value: number | null): string {
  return MOOD_SCALE.find((step) => step.value === value)?.color ?? "#9ca3af";
}

export function moodEmoji(value: number | null): string {
  return MOOD_SCALE.find((step) => step.value === value)?.emoji ?? "·";
}

/** Local-day key (YYYY-MM-DD) — the server runtime is pinned to the owner's
    timezone, so this is stable across server and browser. */
export function dayKey(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

/** A natural inline phrase for the day a reflection targets, relative to
 *  `todayKey`: "today" | "yesterday" | "that day". Reads correctly both as a
 *  question ("How did {label} feel?") and a possessive ("{label}'s
 *  reflection"). The page header already shows the full date, so older days
 *  collapse to "that day" rather than an awkward "on Jun 12" mid-sentence.
 *  `todayKey` is passed in (not derived from `new Date()`) so callers stay
 *  pure and the result agrees with their own day math. */
export function reflectionDayLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "today";
  const [year, month, day] = todayKey.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return "that day";
  }
  // day - 1 rolls back across month/year boundaries via the Date constructor.
  const yesterdayKey = dayKey(new Date(year, month - 1, day - 1));
  if (dateKey === yesterdayKey) return "yesterday";
  return "that day";
}

/** Consecutive-day reflection streak ending today (or yesterday — today not
 *  being reflected yet shouldn't zero the streak mid-day). Takes the day keys
 *  of saved reflections plus `todayKey` so callers stay pure. Duplicate keys
 *  are fine; order doesn't matter. */
export function reflectionStreak(
  reflectedKeys: Iterable<string>,
  todayKey: string,
): number {
  const keys = new Set(reflectedKeys);
  const [year, month, day] = todayKey.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return 0;
  const cursor = new Date(year, month - 1, day);
  // Grace day: if today isn't reflected yet, start counting from yesterday.
  if (!keys.has(dayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (keys.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function isValidRating(value: number): value is 1 | 2 | 3 | 4 | 5 {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

export type ReflectionEntryNote = {
  label: string;
  note: string;
};

/** Auto-captured at save time — a freeze-frame of the day. */
export type ReflectionContextSnapshot = {
  trackedMinutes: number;
  entryCount: number;
  tasksCompleted: number;
  habitsDue: number;
  habitsHit: number;
  entryNotes: ReflectionEntryNote[];
  /** Set when the row was saved without anyone choosing the ratings (an
   *  agent's note-only save). The four rating columns are NOT NULL, so they
   *  hold placeholders; the service reads them back as null. */
  ratingsUnset?: boolean;
};

/**
 * A row nobody rated and that holds only a free note: an assistant's log
 * line (a health sync, a status note), not a reflection. Reflect's history
 * keeps these apart from the days the person actually looked back on.
 */
export function isAssistantNote(reflection: {
  mood: number | null;
  wentWell: string | null;
  carryForward: string | null;
  freeNotes: string | null;
}): boolean {
  const has = (text: string | null) => Boolean(text && text.trim().length > 0);
  return reflection.mood === null && !has(reflection.wentWell) && !has(reflection.carryForward) && has(reflection.freeNotes);
}

export function summarizeSnapshot(snapshot: ReflectionContextSnapshot): string {
  const hours = Math.floor(snapshot.trackedMinutes / 60);
  const minutes = snapshot.trackedMinutes % 60;
  const tracked =
    snapshot.trackedMinutes === 0
      ? "nothing tracked"
      : hours > 0
        ? `${hours}h ${minutes}m tracked`
        : `${minutes}m tracked`;
  const parts = [
    `${tracked} across ${snapshot.entryCount} ${snapshot.entryCount === 1 ? "entry" : "entries"}`,
    `${snapshot.tasksCompleted} ${snapshot.tasksCompleted === 1 ? "task" : "tasks"} completed`,
  ];
  if (snapshot.habitsDue > 0) {
    parts.push(`${snapshot.habitsHit}/${snapshot.habitsDue} habits logged`);
  }
  return parts.join(" · ");
}
