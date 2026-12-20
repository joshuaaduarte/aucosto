// Which tasks are for your job (Josh, 2026-12-14: "we should not be
// recommending me to do work tasks during non working hours unless we
// absolutely need to"; 2026-12-20: "the tasks that are for work should only
// be suggested during working hours").
//
// Most of his job tasks carry no "work" bucket and no Work hub link: they say
// "Lucid" in the title or notes, or sit in a project only the Work hub knows
// by name. So the test reads those cues too. Pure: no DB, tested in
// tests/work-tasks.test.ts. Loaded with real data by services/work-hours.ts.

/** One "project.work_set" event per change, newest per project wins. */
export const PROJECT_WORK_EVENT = "project.work_set";

export type WorkTaskLike = {
  id: string;
  title?: string | null;
  notes?: string | null;
  projectId?: string | null;
  bucket?: string | null;
};

export type WorkSignals = {
  /** Do List ids linked from a Work hub task. */
  workTaskIds?: ReadonlySet<string>;
  /** Project ids linked from a Work hub project. */
  workProjectIds?: ReadonlySet<string>;
  /** Work hub workspace names: the employer ("Lucid"). */
  employerNames?: readonly string[];
  /** Work hub project names, linked or not. */
  workProjectNames?: readonly string[];
  /** Every project's name by id. */
  projectNames?: ReadonlyMap<string, string>;
  /** "Work project" set by hand on the project page: true or false wins. */
  projectMarks?: ReadonlyMap<string, boolean>;
};

/** Job tools that only show up in job tasks. */
const JOB_TOOLS = /\b(jira|confluence)\b/i;
const WORK_WORD = /\bwork\b/i;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A word-bounded, case-blind matcher for any of `names` (3+ letters). */
export function namesPattern(names: readonly string[]): RegExp | null {
  const parts = [...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 3))].map(
    escapeRegExp,
  );
  return parts.length > 0 ? new RegExp(`(?<!\\w)(${parts.join("|")})(?!\\w)`, "i") : null;
}

/**
 * Is this a task for your job? In order:
 * 1. bucket "work", or linked from the Work hub: yes.
 * 2. Its project marked by hand: that answer.
 * 3. Its project is a work project (linked from the Work hub, named like a
 *    Work hub project, or naming the employer): yes.
 * 4. The title names the employer or a job tool: yes.
 * 5. No project, and the notes name the employer, a job tool or say "work": yes.
 * A note in a hobby project that only mentions the employer ("Jack left
 * Lucid") doesn't count.
 */
export function makeWorkTaskTest(signals: WorkSignals): (task: WorkTaskLike) => boolean {
  const employer = namesPattern(signals.employerNames ?? []);
  const workProjectNames = new Set((signals.workProjectNames ?? []).map((name) => name.trim().toLowerCase()));

  const projectIsWork = (projectId: string): boolean => {
    if (signals.workProjectIds?.has(projectId)) return true;
    const name = signals.projectNames?.get(projectId)?.trim();
    if (!name) return false;
    return workProjectNames.has(name.toLowerCase()) || Boolean(employer?.test(name)) || /^work$/i.test(name);
  };

  return (task) => {
    if (task.bucket?.trim().toLowerCase() === "work") return true;
    if (signals.workTaskIds?.has(task.id)) return true;
    if (task.projectId) {
      const mark = signals.projectMarks?.get(task.projectId);
      if (mark !== undefined) return mark;
      if (projectIsWork(task.projectId)) return true;
    }
    const title = task.title ?? "";
    if (employer?.test(title) || JOB_TOOLS.test(title)) return true;
    if (task.projectId) return false;
    const notes = task.notes ?? "";
    return Boolean(employer?.test(notes)) || JOB_TOOLS.test(notes) || WORK_WORD.test(notes);
  };
}

/** Newest mark per project from "project.work_set" events (newest first). */
export function projectMarksFromEvents(
  events: ReadonlyArray<{ refId: string | null; meta: unknown }>,
): Map<string, boolean> {
  const marks = new Map<string, boolean>();
  for (const event of events) {
    if (!event.refId || marks.has(event.refId)) continue;
    const work = (event.meta as { work?: unknown } | null)?.work;
    if (typeof work === "boolean") marks.set(event.refId, work);
  }
  return marks;
}
