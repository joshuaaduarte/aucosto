// "Next time, start with…": one optional line when a project's timer stops,
// handed back when that project is picked up again. It says where you were,
// not what to do: the project's next step stays a task (project-steps.ts).
//
// Event log only: "project.next_time_set" (refId = project id, newest wins,
// empty text clears it). Pure; tested in tests/next-time.test.ts.

export const NEXT_TIME_SET_EVENT = "project.next_time_set";
export const NEXT_TIME_MAX = 160;
/** A shorter sitting has nothing to hand over. */
export const NEXT_TIME_MIN_MINUTES = 10;
/** On a running timer the line is only useful at the start. */
export const NEXT_TIME_SHOW_MINUTES = 10;

export type NextTimeNote = { projectId: string; text: string; at: Date };

export function nextTimeNotes(
  events: ReadonlyArray<{ refId: string | null; meta: unknown; at: Date }>,
): Map<string, NextTimeNote> {
  const notes = new Map<string, NextTimeNote>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const text = (event.meta as { text?: unknown } | null)?.text;
    const clean = typeof text === "string" ? text.trim().slice(0, NEXT_TIME_MAX) : "";
    if (clean) notes.set(event.refId, { projectId: event.refId, text: clean, at: event.at });
    else notes.delete(event.refId);
  }
  return notes;
}

/** Ask only after a real sitting on a project. */
export function asksNextTime(entry: { projectId: string | null; startedAt: Date }, endedAt: Date): boolean {
  return entry.projectId !== null && endedAt.getTime() - entry.startedAt.getTime() >= NEXT_TIME_MIN_MINUTES * 60_000;
}

/** The line for a timer that just started; null when it was written during that timer. */
export function noteForTimer(note: NextTimeNote | undefined, startedAt: Date): string | null {
  return note && note.at <= startedAt ? note.text : null;
}

/** The line to show beside a project: gone once the project has been worked on since. */
export function noteStillOpen(note: NextTimeNote | undefined, lastWorkedAt: Date | null): string | null {
  return note && (!lastWorkedAt || lastWorkedAt <= note.at) ? note.text : null;
}
