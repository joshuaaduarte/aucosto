"use server";

import { listDoItems } from "@/lib/services/do";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listPersons } from "@/lib/services/rolodex";
import { requireViewerContext } from "@/lib/viewer-context";

export type SearchRecord = { id: string; label: string };
export type SearchRecords = { tasks: SearchRecord[]; projects: SearchRecord[]; people: SearchRecord[] };

const NOTHING: SearchRecords = { tasks: [], projects: [], people: [] };

/** Open tasks, projects and people for the Search box. The owner's only. */
export async function loadSearchRecordsAction(): Promise<SearchRecords> {
  const context = await requireViewerContext();
  if (context.role === "partner") return NOTHING;
  const userId = context.effectiveUserId;
  const [tasks, projects, people] = await Promise.all([
    listDoItems(userId).catch(() => []),
    listProjectPickerOptions(userId).catch(() => []),
    listPersons(userId).catch(() => []),
  ]);
  return {
    tasks: tasks.filter((task) => task.status !== "done").map((task) => ({ id: task.id, label: task.title })),
    projects: projects.map((project) => ({ id: project.id, label: project.name })),
    people: people.map((person) => ({ id: person.id, label: person.displayName })),
  };
}
