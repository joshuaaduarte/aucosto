// Project tools: each project's links to GitHub, Linear, Vercel, Slack and
// Notion (event log only, "project.links_set"), and what in those tools waits
// on you (live reads in src/lib/project-tools-api.ts, rules in
// src/lib/project-tools.ts). Part of the projects tool.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, findLatestEvent, recordEvent } from "@/lib/services/events";
import { listProjectPickerOptions } from "@/lib/services/projects";
import type { WorkMoment } from "@/lib/project-evidence";
import {
  PROJECT_LINKS_EVENT,
  hasAnyLink,
  needsForProject,
  normalizeLinks,
  parseLinksMeta,
  statusLines,
  toolButtons,
  type NeedLine,
  type ProjectLinks,
  type ProjectLinksMeta,
  type ProjectNeeds,
  type ToolButton,
  type ToolKind,
  type ToolSignals,
} from "@/lib/project-tools";
import {
  clearProjectToolsCache,
  fetchGithubMoments,
  fetchGithubSignals,
  fetchLinearMoments,
  fetchLinearSignals,
  fetchVercelSignals,
  toolKeysPresent,
} from "@/lib/project-tools-api";

/** Links for one project. Cosmetic read: empty on failure. */
export async function getProjectLinks(
  userId: string,
  projectId: string,
): Promise<{ links: ProjectLinks; meta: ProjectLinksMeta }> {
  requireCan(userId, "projects", "read");
  try {
    const event = await findLatestEvent(userId, PROJECT_LINKS_EVENT, projectId);
    return parseLinksMeta(event?.meta);
  } catch (error) {
    console.error("[project-tools] getProjectLinks failed", error);
    return parseLinksMeta(null);
  }
}

/** The newest links per project, for every project that has any. */
export async function listProjectLinks(userId: string): Promise<Map<string, ProjectLinks>> {
  requireCan(userId, "projects", "read");
  const out = new Map<string, ProjectLinks>();
  try {
    const events = await listEventsOfTypeSince(userId, PROJECT_LINKS_EVENT, new Date(0), { limit: 500 });
    for (const event of events) {
      if (!event.refId || out.has(event.refId)) continue; // newest first: first seen wins
      out.set(event.refId, parseLinksMeta(event.meta).links);
    }
  } catch (error) {
    console.error("[project-tools] listProjectLinks failed", error);
  }
  for (const [id, links] of out) if (!hasAnyLink(links)) out.delete(id);
  return out;
}

export type SaveLinksResult =
  | { ok: true; meta: ProjectLinksMeta }
  | { ok: false; errors: Partial<Record<ToolKind, string>> };

export async function setProjectLinks(
  userId: string,
  projectId: string,
  input: ProjectLinksMeta,
): Promise<SaveLinksResult> {
  requireCan(userId, "projects", "write");
  const projects = await listProjectPickerOptions(userId);
  if (!projects.some((project) => project.id === projectId)) throw new Error("Project not found.");
  const { meta, errors } = normalizeLinks(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  await recordEvent({ userId, tool: "projects", type: PROJECT_LINKS_EVENT, refId: projectId, meta });
  clearProjectToolsCache();
  return { ok: true, meta };
}

async function readSignals(links: ProjectLinks): Promise<ToolSignals> {
  const [github, linear, vercel] = await Promise.all([
    links.github ? fetchGithubSignals(links.github) : Promise.resolve(null),
    links.linear ? fetchLinearSignals(links.linear) : Promise.resolve(null),
    links.vercel ? fetchVercelSignals(links.vercel) : Promise.resolve(null),
  ]);
  return { github, linear, vercel };
}

export type ProjectToolsView = {
  meta: ProjectLinksMeta;
  buttons: ToolButton[];
  needs: NeedLine[];
  status: { kind: ToolKind; text: string }[];
  /** Linked tools Aucosto can't read: no key, or the read failed. */
  missing: { kind: ToolKind; reason: "no-key" | "failed" }[];
};

/** Everything the project page's Tools section shows. */
export async function getProjectToolsView(
  userId: string,
  projectId: string,
  now: Date,
): Promise<ProjectToolsView> {
  const { links, meta } = await getProjectLinks(userId, projectId);
  const signals = await readSignals(links);
  const keys = toolKeysPresent();
  const missing: ProjectToolsView["missing"] = [];
  for (const kind of ["github", "linear", "vercel"] as const) {
    if (!links[kind]) continue;
    if (!keys[kind]) missing.push({ kind, reason: "no-key" });
    else if (!signals[kind]) missing.push({ kind, reason: "failed" });
  }
  return {
    meta,
    buttons: toolButtons(links),
    needs: needsForProject(links, signals, now),
    status: statusLines(links, signals, now),
    missing,
  };
}

/**
 * What waits on you across projects that aren't done, for Today's For you
 * row. Never throws; projects with nothing waiting are left out.
 */
export async function listProjectNeeds(userId: string, now: Date): Promise<ProjectNeeds[]> {
  try {
    const [linksById, projects] = await Promise.all([
      listProjectLinks(userId),
      listProjectPickerOptions(userId),
    ]);
    const live = projects.filter((project) => linksById.has(project.id)).slice(0, 6);
    const results = await Promise.all(
      live.map(async (project) => {
        const links = linksById.get(project.id)!;
        const signals = await readSignals(links);
        return { projectId: project.id, name: project.name, lines: needsForProject(links, signals, now) };
      }),
    );
    return results.filter((result) => result.lines.length > 0);
  } catch (error) {
    console.error("[project-tools] listProjectNeeds failed", error);
    return [];
  }
}

/** My activity in linked GitHub repos and Linear teams since `from`. Empty without keys; never throws. */
export async function listProjectMoments(userId: string, from: Date): Promise<WorkMoment[]> {
  requireCan(userId, "projects", "read");
  const keys = toolKeysPresent();
  if (!keys.github && !keys.linear) return [];
  try {
    const [linksById, projects] = await Promise.all([listProjectLinks(userId), listProjectPickerOptions(userId)]);
    const lists = await Promise.all(
      projects
        .filter((project) => linksById.has(project.id))
        .slice(0, 6)
        .map(async (project) => {
          const links = linksById.get(project.id)!;
          const [github, linear] = await Promise.all([
            links.github ? fetchGithubMoments(links.github, from) : null,
            links.linear ? fetchLinearMoments(links.linear, from) : null,
          ]);
          return [...(github ?? []), ...(linear ?? [])].map((row) => ({ ...row, projectId: project.id, project: project.name }));
        }),
    );
    return lists.flat();
  } catch (error) {
    console.error("[project-tools] listProjectMoments failed", error);
    return [];
  }
}
