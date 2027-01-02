// Which part of life a task belongs to: the job, home and family, Dash, or
// your own things (Josh, 2027-01-01: the Do List "should be able to
// differentiate things that need to be done for work vs ... for ana and the
// household, dash, and other personal projects", worked out by rules).
//
// In order, first answer wins:
// 1. The area set on the task (stored as its bucket).
// 2. A task for the job (src/lib/work-tasks.ts).
// 3. The area set on its project.
// 4. Names your partner in the title.
// 5. Its project's name, then, for tasks with no project, its own words.
// 6. Otherwise it's yours.
//
// Pure: tested in tests/task-areas.test.ts, loaded by services/work-hours.ts (loadAreaTest).

import { PROJECT_WORK_EVENT, type WorkTaskLike } from "@/lib/work-tasks";

export const TASK_AREAS = ["work", "home", "dash", "personal"] as const;
export type TaskArea = (typeof TASK_AREAS)[number];

export const AREA_LABEL: Record<TaskArea, string> = {
  work: "Work",
  home: "Home & Ana",
  dash: "Dash",
  personal: "Personal",
};

/** A project's area travels in the same event as its "Work project" mark. */
export const PROJECT_AREA_EVENT = PROJECT_WORK_EVENT;

export function isTaskArea(value: unknown): value is TaskArea {
  return typeof value === "string" && (TASK_AREAS as readonly string[]).includes(value);
}

/** Buckets people already use, and the area each one means. */
const BUCKET_AREA: Record<string, TaskArea> = {
  work: "work",
  home: "home",
  family: "home",
  household: "home",
  wedding: "home",
  dash: "dash",
  business: "dash",
  personal: "personal",
  health: "personal",
  admin: "personal",
};

export function bucketArea(bucket: string | null | undefined): TaskArea | null {
  return BUCKET_AREA[bucket?.trim().toLowerCase() ?? ""] ?? null;
}

const PARTNER = /\bana('?s)?\b/i;
const DASH = /\bdash\b/i;
const HOME_PROJECT = /\b(home|house|household|apartment|family|garden|loft|move|moving|wedding)\b/i;
/** Something you're making is yours, unless it names your partner. */
const MAKING = /^(build|make|design|sketch|draw|paint|sew|improve|rebuild|practi[sc]e|learn|try)\b/i;
const HOME_WORDS =
  /\b(grocer(y|ies)|laundry|dishes|trash|vacuum|chores?|rent|lease|apartment|landlord|arlo|dog|vet|kia|toyota|car|oil change|parents?|mom|dad|family|wedding|dinner|meal prep|christmas|furniture)\b/i;

export type AreaSignals = {
  isWork: (task: WorkTaskLike) => boolean;
  projectNames?: ReadonlyMap<string, string>;
  projectAreas?: ReadonlyMap<string, TaskArea>;
};

export function makeAreaTest(signals: AreaSignals): (task: WorkTaskLike) => TaskArea {
  return (task) => {
    const set = bucketArea(task.bucket);
    if (set) return set;
    if (signals.isWork(task)) return "work";
    const marked = task.projectId ? signals.projectAreas?.get(task.projectId) : undefined;
    if (marked) return marked;
    const title = task.title?.trim() ?? "";
    if (PARTNER.test(title)) return "home";
    const project = task.projectId ? signals.projectNames?.get(task.projectId) : undefined;
    if (project) {
      if (DASH.test(project)) return "dash";
      return HOME_PROJECT.test(project) ? "home" : "personal";
    }
    if (DASH.test(title)) return "dash";
    if (MAKING.test(title)) return "personal";
    return HOME_WORDS.test(title) ? "home" : "personal";
  };
}

/** Newest area per project (events newest first). Older marks only said work or not. */
export function projectAreasFromEvents(
  events: ReadonlyArray<{ refId: string | null; meta: unknown }>,
): Map<string, TaskArea> {
  const areas = new Map<string, TaskArea>();
  const seen = new Set<string>();
  for (const event of events) {
    if (!event.refId || seen.has(event.refId)) continue;
    seen.add(event.refId);
    const area = (event.meta as { area?: unknown } | null)?.area;
    if (isTaskArea(area)) areas.set(event.refId, area);
  }
  return areas;
}

/** Open tasks per area, for the filter row. */
export function countAreas(areas: Iterable<TaskArea>): Record<TaskArea, number> {
  const counts: Record<TaskArea, number> = { work: 0, home: 0, dash: 0, personal: 0 };
  for (const area of areas) counts[area] += 1;
  return counts;
}
