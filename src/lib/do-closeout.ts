// Tracked work offers to close tasks: a finished time entry from today or
// yesterday that looks like an open Today task ("Work (Lucid): process spec
// sheets" and "Review each process spec sheet before lunch") becomes a row in
// "Did these happen?" asking whether the task is done. Never completes
// anything by itself. Pure; the service is services/do/closeout.ts.

export const CLOSEOUT_DISMISSED_EVENT = "do.closeout_dismissed";

const STOP_WORDS = new Set([
  "the", "a", "an", "to", "and", "with", "for", "each", "before", "my", "of", "on", "in", "at",
  "by", "from", "up", "out", "or", "is", "it", "this", "that", "some", "all", "about", "into",
  "after", "our", "your", "me", "do", "get", "re",
  // Tracker filler: "Dash work", "planning session".
  "work", "session", "block", "time",
]);

function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Lowercase, punctuation stripped, single spaces. */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** The words that carry meaning, plurals folded ("sheets" → "sheet"). */
export function significantWords(title: string): string[] {
  const words = normalizeTitle(title)
    .split(" ")
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map(singular);
  return [...new Set(words)];
}

/**
 * Same normalised title, or at least two shared significant words covering
 * 60% or more of the shorter title's significant words.
 */
export function titlesMatch(entryLabel: string, taskTitle: string): boolean {
  const a = normalizeTitle(entryLabel);
  const b = normalizeTitle(taskTitle);
  if (!a || !b) return false;
  if (a === b) return true;
  const wordsA = significantWords(entryLabel);
  const wordsB = new Set(significantWords(taskTitle));
  const shared = wordsA.filter((word) => wordsB.has(word)).length;
  const shorter = Math.min(wordsA.length, wordsB.size);
  return shared >= 2 && shorter > 0 && shared / shorter >= 0.6;
}

export type CloseoutEntry = {
  id: string;
  label: string;
  startedAt: Date;
  endedAt: Date | null;
  doItemId: string | null;
};

export type CloseoutTask = { id: string; title: string };

export type CloseoutOffer = {
  taskId: string;
  taskTitle: string;
  /** What was tracked, shortened ("process spec sheets"). */
  trackedLabel: string;
  minutes: number;
  /** Matching entries not yet linked to the task (linked on Done). */
  unlinkedEntryIds: string[];
};

/** "Work (Lucid): process spec sheets" → "process spec sheets". */
export function shortLabel(label: string): string {
  const tail = label.split(":").pop()?.trim();
  return tail || label.trim();
}

/**
 * One offer per task with matching finished entries. Entries already linked
 * to a task count for that task only. Each entry backs at most one task
 * (the first open task it matches, in the order given).
 */
export function closeoutOffers(
  entries: CloseoutEntry[],
  tasks: CloseoutTask[],
  options: { dismissedTaskIds?: ReadonlySet<string> } = {},
): CloseoutOffer[] {
  const offers = new Map<string, CloseoutOffer & { latest: number }>();
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  for (const entry of entries) {
    if (!entry.endedAt) continue;
    let task: CloseoutTask | undefined;
    if (entry.doItemId) {
      task = taskById.get(entry.doItemId);
    } else {
      task = tasks.find((candidate) => titlesMatch(entry.label, candidate.title));
    }
    if (!task || options.dismissedTaskIds?.has(task.id)) continue;
    const minutes = Math.max(0, Math.round((entry.endedAt.getTime() - entry.startedAt.getTime()) / 60000));
    const current = offers.get(task.id) ?? {
      taskId: task.id,
      taskTitle: task.title,
      trackedLabel: shortLabel(entry.label),
      minutes: 0,
      unlinkedEntryIds: [],
      latest: 0,
    };
    current.minutes += minutes;
    if (!entry.doItemId) current.unlinkedEntryIds.push(entry.id);
    if (entry.endedAt.getTime() > current.latest) {
      current.latest = entry.endedAt.getTime();
      current.trackedLabel = shortLabel(entry.label);
    }
    offers.set(task.id, current);
  }
  return [...offers.values()]
    .filter((offer) => offer.minutes > 0)
    .sort((a, b) => b.latest - a.latest)
    .map(({ latest, ...offer }) => {
      void latest;
      return offer;
    });
}
