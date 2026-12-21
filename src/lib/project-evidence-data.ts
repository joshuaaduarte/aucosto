// Loads what can name an untracked stretch of one day (rules:
// src/lib/project-evidence.ts): planned blocks, project tasks ticked off, and
// the project tools. Composes services only. Cosmetic: never throws.

import "server-only";
import { after } from "next/server";
import type { PlannedBlock, WorkMoment } from "@/lib/project-evidence";
import { getCalendarItemCategoryIds, listCalendarItems } from "@/lib/services/calendar";
import { listCompletedDoItemsSince } from "@/lib/services/do";
import { listProjectMoments } from "@/lib/services/project-tools";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listTimeCategories } from "@/lib/services/time-categories";

/** The page waits this long for GitHub and Linear; a slower answer is kept for the next load. */
const TOOLS_WAIT_MS = 800;

export type DayEvidence = { blocks: PlannedBlock[]; moments: WorkMoment[] };

export async function loadDayEvidence(userId: string, from: Date, to: Date): Promise<DayEvidence> {
  try {
    const tools = listProjectMoments(userId, from);
    after(() => tools);
    const itemsRead = listCalendarItems(userId, { from, to });
    const [items, categoryIds, categories, done, projects, toolMoments] = await Promise.all([
      itemsRead,
      itemsRead.then((rows) => getCalendarItemCategoryIds(userId, rows.map((row) => row.id))),
      listTimeCategories(userId, { includeHidden: true }),
      listCompletedDoItemsSince(userId, from),
      listProjectPickerOptions(userId),
      Promise.race([tools, new Promise<WorkMoment[]>((resolve) => setTimeout(() => resolve([]), TOOLS_WAIT_MS))]),
    ]);
    const names = new Map(projects.map((project) => [project.id, project.name]));
    const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
    const taskMoments = done.flatMap((task): WorkMoment[] => {
      const project = task.projectId ? names.get(task.projectId) : undefined;
      return project && task.projectId && task.completedAt
        ? [{ projectId: task.projectId, project, kind: "task", at: task.completedAt }]
        : [];
    });
    return {
      blocks: items
        .filter((item) => !item.allDay)
        .map((item) => ({ title: item.title, category: categoryNames.get(categoryIds.get(item.id) ?? "") ?? null, start: item.startsAt, end: item.endsAt })),
      moments: [...taskMoments, ...toolMoments].filter((moment) => moment.at < to),
    };
  } catch (error) {
    console.error("[project-evidence] load failed", error);
    return { blocks: [], moments: [] };
  }
}
