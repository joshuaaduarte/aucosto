// "What comes off?": before picking three things for next week, one thing to
// drop, park or hand off. Suggests what the week itself says is stuck: a
// project in Now with no time, a habit nobody did, a task that has sat on
// Today or Next the longest. Never one of last week's finished things, and
// never one with a date on it. Pure; tested in tests/take-off.test.ts.

export type TakeOffKind = "project" | "habit" | "task";
export type TakeOffRow = { kind: TakeOffKind; id: string; title: string; why: string };

export const TAKE_OFF_EVENT = "review.took_off";
export const TAKE_OFF_TASKS = 3;
/** A task newer than this hasn't had its chance yet. */
export const TAKE_OFF_AFTER_DAYS = 7;

export function takeOffRows(input: {
  projects: ReadonlyArray<{ id: string; name: string; minutes: number; dated: boolean }>;
  habits: ReadonlyArray<{ id: string; title: string; done: number; due: number }>;
  tasks: ReadonlyArray<{ id: string; title: string; lane: string; createdAt: Date; dated: boolean }>;
  now: Date;
}): TakeOffRow[] {
  const quiet = input.projects
    .filter((project) => project.minutes === 0 && !project.dated)
    .slice(0, 1)
    .map((project): TakeOffRow => ({ kind: "project", id: project.id, title: project.name, why: "Project, no time last week" }));
  // Only while something else is still in Now: parking the last one isn't focus.
  const projects = input.projects.length > 1 ? quiet : [];
  const habits = input.habits
    .filter((habit) => habit.done === 0 && habit.due > 0)
    .slice(0, 1)
    .map((habit): TakeOffRow => ({ kind: "habit", id: habit.id, title: habit.title, why: `Habit, 0 of ${habit.due} last week` }));
  const age = (task: { createdAt: Date }) => Math.floor((input.now.getTime() - task.createdAt.getTime()) / 86_400_000);
  const tasks = input.tasks
    .filter((task) => age(task) >= TAKE_OFF_AFTER_DAYS && (task.lane === "today" || task.lane === "next") && !task.dated)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, TAKE_OFF_TASKS)
    .map((task): TakeOffRow => ({ kind: "task", id: task.id, title: task.title, why: `Task, on the list ${age(task)} days` }));
  return [...projects, ...habits, ...tasks];
}
