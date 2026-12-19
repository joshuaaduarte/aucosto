// Live reads from a project's outside tools, with keys from the environment:
// GITHUB_TOKEN (fine-grained, read-only), LINEAR_API_KEY (personal key),
// VERCEL_TOKEN. Rules for what the answers mean live in src/lib/project-tools.ts.
//
// Every read is cosmetic: a missing key, a timeout or an error returns null
// and the page carries on. Answers are kept in memory for a few minutes so
// Today doesn't wait on three APIs at every load. The *_API_URL overrides are
// for local testing against a stand-in server.

import "server-only";
import type {
  GithubLink,
  GithubPull,
  GithubSignals,
  LinearIssue,
  LinearLink,
  LinearSignals,
  ToolKind,
  VercelLink,
  VercelSignals,
} from "@/lib/project-tools";

const TIMEOUT_MS = 3_500;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 200;

const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T | null;
  const value = await load();
  if (cache.size >= CACHE_LIMIT) cache.clear();
  // Failures are kept too, for a shorter while, so a down API isn't hit every load.
  cache.set(key, { at: value === null ? Date.now() - CACHE_MS + 60_000 : Date.now(), value });
  return value;
}

/** Forget cached answers (after links change). */
export function clearProjectToolsCache(): void {
  cache.clear();
}

function env(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** Which tools Aucosto holds a key for. */
export function toolKeysPresent(): Record<ToolKind, boolean> {
  return {
    github: Boolean(env("GITHUB_TOKEN")),
    linear: Boolean(env("LINEAR_API_KEY")),
    vercel: Boolean(env("VERCEL_TOKEN")),
    slack: false,
    notion: false,
  };
}

async function fetchJson(url: string, init: RequestInit, label: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!response.ok) {
      console.error(`[project-tools] ${label} answered ${response.status}`);
      return null;
    }
    return await response.json();
  } catch (error) {
    console.error(`[project-tools] ${label} failed`, error instanceof Error ? error.message : error);
    return null;
  }
}

// ── GitHub ──────────────────────────────────────────────────────────────────

const githubBase = () => env("GITHUB_API_URL") ?? "https://api.github.com";

function toPulls(json: unknown): GithubPull[] | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { items?: unknown }).items)) return null;
  return ((json as { items: Record<string, unknown>[] }).items)
    .map((item) => ({
      number: Number(item.number),
      title: String(item.title ?? ""),
      url: String(item.html_url ?? ""),
    }))
    .filter((pr) => Number.isFinite(pr.number) && pr.url.startsWith("https://"));
}

export async function fetchGithubSignals(link: GithubLink): Promise<GithubSignals | null> {
  const token = env("GITHUB_TOKEN");
  if (!token) return null;
  const repo = `${link.owner}/${link.repo}`;
  return cached(`github:${repo}`, async () => {
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "aucosto",
    };
    const search = (q: string) =>
      fetchJson(
        `${githubBase()}/search/issues?per_page=20&q=${encodeURIComponent(`repo:${repo} is:pr is:open ${q}`)}`,
        { headers },
        "github search",
      );
    const [reviews, changes, mine] = await Promise.all([
      search("review-requested:@me"),
      search("author:@me review:changes_requested"),
      search("author:@me"),
    ]);
    const reviewRequested = toPulls(reviews);
    const changesRequested = toPulls(changes);
    const myOpen = mine && typeof mine === "object" ? Number((mine as { total_count?: unknown }).total_count) : NaN;
    if (!reviewRequested || !changesRequested || !Number.isFinite(myOpen)) return null;
    return { reviewRequested, changesRequested, myOpen };
  });
}

// ── Linear ──────────────────────────────────────────────────────────────────

const linearBase = () => env("LINEAR_API_URL") ?? "https://api.linear.app/graphql";

const LINEAR_QUERY = `query AssignedIssues($filter: IssueFilter) {
  viewer {
    organization { urlKey }
    assignedIssues(first: 50, filter: $filter) {
      nodes { identifier title url dueDate priority state { type } cycle { isActive } }
    }
  }
}`;

export async function fetchLinearSignals(link: LinearLink): Promise<LinearSignals | null> {
  const key = env("LINEAR_API_KEY");
  if (!key) return null;
  return cached(`linear:${link.workspace}:${link.teamKey ?? "*"}`, async () => {
    const filter: Record<string, unknown> = { state: { type: { nin: ["completed", "canceled"] } } };
    if (link.teamKey) filter.team = { key: { eq: link.teamKey } };
    const json = await fetchJson(
      linearBase(),
      {
        method: "POST",
        // Personal API keys go bare, without "Bearer".
        headers: { Authorization: key, "Content-Type": "application/json" },
        body: JSON.stringify({ query: LINEAR_QUERY, variables: { filter } }),
      },
      "linear",
    );
    const viewer = (json as { data?: { viewer?: Record<string, unknown> } } | null)?.data?.viewer;
    const nodes = (viewer?.assignedIssues as { nodes?: unknown } | undefined)?.nodes;
    if (!viewer || !Array.isArray(nodes)) return null;
    const urlKey = (viewer.organization as { urlKey?: unknown } | undefined)?.urlKey;
    const workspace = typeof urlKey === "string" && urlKey ? urlKey : link.workspace;
    const assigned: LinearIssue[] = (nodes as Record<string, unknown>[])
      .map((node) => ({
        identifier: String(node.identifier ?? ""),
        title: String(node.title ?? ""),
        url: String(node.url ?? ""),
        dueDate: typeof node.dueDate === "string" ? node.dueDate.slice(0, 10) : null,
        priority: Number(node.priority ?? 0) || 0,
        stateType: String((node.state as { type?: unknown } | null)?.type ?? ""),
        inActiveCycle: Boolean((node.cycle as { isActive?: unknown } | null)?.isActive),
      }))
      .filter((issue) => issue.identifier && issue.url.startsWith("https://"));
    return { assigned, myIssuesUrl: `https://linear.app/${workspace}/my-issues/assigned` };
  });
}

// ── Vercel ──────────────────────────────────────────────────────────────────

const vercelBase = () => env("VERCEL_API_URL") ?? "https://api.vercel.com";

export async function fetchVercelSignals(link: VercelLink): Promise<VercelSignals | null> {
  const token = env("VERCEL_TOKEN");
  if (!token) return null;
  return cached(`vercel:${link.team}/${link.project}`, async () => {
    const params = new URLSearchParams({
      projectId: link.project,
      target: "production",
      limit: "1",
      slug: link.team,
    });
    const json = await fetchJson(
      `${vercelBase()}/v6/deployments?${params}`,
      { headers: { Authorization: `Bearer ${token}` } },
      "vercel deployments",
    );
    const list = (json as { deployments?: unknown } | null)?.deployments;
    if (!Array.isArray(list)) return null;
    const first = list[0] as Record<string, unknown> | undefined;
    if (!first) return { latestProduction: null };
    const inspector = typeof first.inspectorUrl === "string" ? first.inspectorUrl : null;
    return {
      latestProduction: {
        state: String(first.state ?? first.readyState ?? "UNKNOWN").toUpperCase(),
        createdAt: Number(first.created ?? first.createdAt ?? 0),
        inspectorUrl: inspector
          ? inspector.startsWith("http")
            ? inspector
            : `https://${inspector}`
          : null,
      },
    };
  });
}
