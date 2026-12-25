// Moving the projects in Now along: which one to lead with, what to say about
// it, and the open slots offered for its next step. Pure; tested in
// tests/project-steps.test.ts. Data: project-steps-data.ts. Writes:
// services/project-steps.ts.
//
// What the rules rest on:
// - A set time for the step ("Pick a time"): deciding when and where you'll
//   act raises follow-through (Sheeran, Listrom & Gollwitzer 2024, 642 tests).
// - One project at a time on Today: planning the when of several goals at once
//   lowers commitment to them (Dalton & Spiller 2012).
// - A small next step rather than the whole project: close subgoals beat far
//   ones (Bandura & Schunk 1981; children learning maths, later work is mixed).
// - Hours shown plainly: monitoring progress helps goals (Harkin et al. 2016,
//   138 studies).
// Not from research, just defaults: 30 minutes, 21 days, three projects in Now.

import { localDayKey } from "./plan-baseline";
import { budgetPace, type NextStep, type StepOption } from "./projects";

/** A next step should fit in one sitting. */
export const STEP_MINUTES = 30;
/** A finish date this close puts its project first. */
export const STEP_DEADLINE_DAYS = 21;
const DAY_MS = 86_400_000;

export type StepSlot = { iso: string; label: string };

/** Everything the next-step control needs, safe to hand to the browser. */
export type NextStepView = {
  projectId: string;
  projectName: string;
  step: NextStep | null;
  /** Other open tasks that could come next. */
  others: StepOption[];
  /** Open half hours in the next week. */
  slots: StepSlot[];
  /** When the step is already on the calendar: "Sat 9:00 AM". */
  booked: string | null;
  /** A timer is running on the step or the project. */
  running: boolean;
  /** A task for the job, outside working hours: listed, never pushed. */
  workLater: boolean;
};

export type StepProject = {
  id: string;
  name: string;
  status: string;
  nextStep: NextStep | null;
  lastWorkedAt: Date | null;
  daysUntilTarget: number | null;
};

/** Whole local days since the last tracked time; null when there is none. */
export function daysQuiet(lastWorkedAt: Date | null, now: Date): number | null {
  if (!lastWorkedAt) return null;
  const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.max(0, Math.round((day(now) - day(lastWorkedAt)) / DAY_MS));
}

/** "No time in 12 days" / "No time logged yet"; null when it moved in the last two days. */
export function quietLine(lastWorkedAt: Date | null, now: Date): string | null {
  const days = daysQuiet(lastWorkedAt, now);
  if (days === null) return "No time logged yet";
  return days >= 3 ? `No time in ${days} days` : null;
}

/** "No time in 12 days · 0m of 7h this week"; the pace alone while it's moving. */
export function progressLine(
  project: { lastWorkedAt: Date | null; weekMinutes: number; timeBudgetMinutes: number | null },
  now: Date,
  restDays?: ReadonlySet<string>,
): string | null {
  const quiet = quietLine(project.lastWorkedAt, now);
  const pace = budgetPace({ weekMinutes: project.weekMinutes, budgetMinutes: project.timeBudgetMinutes, now, restDays });
  // Nothing counts how long it's been on a day off.
  if (!quiet || restDays?.has(localDayKey(now))) return pace?.line ?? null;
  // Already saying it's quiet: the hours need no second "Behind".
  const hours = pace?.line.replace(/^Behind: /, "").replace(/, about .* by now$/, "");
  return [quiet, hours].filter(Boolean).join(" · ");
}

/**
 * The project to lead with: one that has moved today, or whose step already
 * has a time, can wait. Then a close finish date, then the longest quiet one.
 */
export function orderForPush<T extends StepProject>(
  projects: T[],
  now: Date,
  settled: ReadonlySet<string> = new Set(),
): T[] {
  const score = (project: T) => {
    const quiet = daysQuiet(project.lastWorkedAt, now);
    const target = project.daysUntilTarget;
    return {
      waits: settled.has(project.id) || quiet === 0 ? 1 : 0,
      deadline: target !== null && target >= 0 && target <= STEP_DEADLINE_DAYS ? target : Infinity,
      quiet: quiet ?? Infinity,
    };
  };
  return projects
    .map((project) => ({ project, ...score(project) }))
    .sort((a, b) => {
      if (a.waits !== b.waits) return a.waits - b.waits;
      if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
      if (a.quiet !== b.quiet) return a.quiet > b.quiet ? -1 : 1;
      return a.project.name.localeCompare(b.project.name);
    })
    .map((row) => row.project);
}

/**
 * The one project Today asks about, or null. One plan at a time: once any of
 * them has a time, a running timer or time logged today, the rest can wait.
 * `rows` come from orderForPush, so the first that may be pushed leads.
 */
export function pickPush<
  T extends {
    project: Pick<StepProject, "lastWorkedAt">;
    view: Pick<NextStepView, "booked" | "running" | "workLater">;
  },
>(rows: T[], now: Date): T | null {
  if (rows.some(({ project, view }) => view.booked || view.running || daysQuiet(project.lastWorkedAt, now) === 0)) {
    return null;
  }
  return rows.find(({ view }) => !view.workLater) ?? null;
}

/** The one-line ask on Today for the project that needs a push. */
export function pushHeadline(
  project: StepProject,
  now: Date,
  more: number,
): { title: string; detail: string } {
  const why =
    project.daysUntilTarget !== null && project.daysUntilTarget >= 0 && project.daysUntilTarget <= STEP_DEADLINE_DAYS
      ? project.daysUntilTarget === 0
        ? "Finish date is today"
        : `${project.daysUntilTarget} day${project.daysUntilTarget === 1 ? "" : "s"} left`
      : quietLine(project.lastWorkedAt, now);
  const rest = more > 0 ? `${more} more project${more === 1 ? "" : "s"}` : null;
  return {
    title: project.nextStep ? `${project.name}: ${project.nextStep.title}` : `${project.name} needs a next step`,
    detail: [why ?? "Next step", rest].filter(Boolean).join(" · "),
  };
}
