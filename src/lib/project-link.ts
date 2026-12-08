// Which project does a time entry belong to? Pure rules, shared by the time
// service (every timer and logged entry) and tests.
//
// Order: an explicit project wins; then the linked task's project; then a
// linked calendar block's project; then a category that is exactly a live
// project's name ("Dash" time goes to the Dash project). Done and archived
// projects never pick up new time by inference.

export type LinkableProject = { id: string; name: string; status: string | null };

export type ProjectLinkHints = {
  projectId?: string | null;
  taskProjectId?: string | null;
  blockProjectId?: string | null;
  category?: string | null;
};

const CLOSED = new Set(["done", "archived"]);

export function isOpenProject(project: Pick<LinkableProject, "status">): boolean {
  return !CLOSED.has((project.status ?? "").toLowerCase());
}

/** The project a category name points at, when exactly one open project has that name. */
export function projectForCategory(
  category: string | null | undefined,
  projects: LinkableProject[],
): string | null {
  const wanted = category?.trim().toLowerCase();
  if (!wanted) return null;
  const hits = projects.filter(
    (p) => isOpenProject(p) && p.name.trim().toLowerCase() === wanted,
  );
  return hits.length === 1 ? hits[0]!.id : null;
}

export function inferEntryProjectId(
  hints: ProjectLinkHints,
  projects: LinkableProject[],
): string | null {
  if (hints.projectId) return hints.projectId;
  if (hints.taskProjectId) return hints.taskProjectId;
  if (hints.blockProjectId) return hints.blockProjectId;
  return projectForCategory(hints.category, projects);
}

/** The project a calendar block belongs to: a project block, or a task block whose task has one. */
export function blockProjectId(
  block: { sourceTool: string | null; sourceRefId: string | null } | null | undefined,
  taskProjectId: string | null = null,
): string | null {
  if (!block?.sourceRefId) return null;
  if (block.sourceTool === "project") return block.sourceRefId;
  if (block.sourceTool === "do") return taskProjectId;
  return null;
}
