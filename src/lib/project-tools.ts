// Project tools: the outside tools a project lives in (GitHub, Linear,
// Vercel, Slack, Notion) and what in them waits on you.
//
// Links are event-log only: one "project.links_set" event per save
// (refId = project id, meta = the links as typed, normalized); the newest per
// project wins. GitHub, Linear and Vercel are read live with keys from the
// environment (src/lib/project-tools-api.ts); Slack and Notion are links only.
//
// Pure module: parsing, hrefs and the "needs you" rules, tested in
// tests/project-tools.test.ts.

export const PROJECT_LINKS_EVENT = "project.links_set";

export type ToolKind = "github" | "linear" | "vercel" | "slack" | "notion";
export const TOOL_KINDS: ToolKind[] = ["github", "linear", "vercel", "slack", "notion"];

export const TOOL_LABELS: Record<ToolKind, string> = {
  github: "GitHub",
  linear: "Linear",
  vercel: "Vercel",
  slack: "Slack",
  notion: "Notion",
};

/** The environment variable that lets Aucosto read each tool (Slack, Notion: none yet). */
export const TOOL_ENV_KEYS: Partial<Record<ToolKind, string>> = {
  github: "GITHUB_TOKEN",
  linear: "LINEAR_API_KEY",
  vercel: "VERCEL_TOKEN",
};

export type GithubLink = { owner: string; repo: string };
export type LinearLink = { url: string; workspace: string; teamKey: string | null };
export type VercelLink = { team: string; project: string };

export type ProjectLinks = {
  github: GithubLink | null;
  linear: LinearLink | null;
  vercel: VercelLink | null;
  slack: string | null;
  notion: string | null;
};

/** What is saved in the event and shown back in the form. */
export type ProjectLinksMeta = Partial<Record<ToolKind, string>>;

export const EMPTY_LINKS: ProjectLinks = {
  github: null,
  linear: null,
  vercel: null,
  slack: null,
  notion: null,
};

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

function asUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function hostIs(url: URL, ...hosts: string[]): boolean {
  const host = url.hostname.toLowerCase();
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

/** "owner/repo", or any github.com URL inside the repo. */
export function parseGithub(raw: string): GithubLink | null {
  const value = raw.trim().replace(/\.git$/, "");
  if (!value) return null;
  const short = value.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (short && !value.includes(".com")) return { owner: short[1]!, repo: short[2]! };
  const url = asUrl(value);
  if (!url || !hostIs(url, "github.com")) return null;
  const [owner, repo] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo)) return null;
  return { owner, repo: repo.replace(/\.git$/, "") };
}

/** A linear.app URL: the workspace, plus the team key when it is a team link. */
export function parseLinear(raw: string): LinearLink | null {
  const url = asUrl(raw.trim());
  if (!url || !hostIs(url, "linear.app")) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const workspace = parts[0];
  if (!workspace || !NAME.test(workspace)) return null;
  const teamIndex = parts.indexOf("team");
  const key = teamIndex >= 0 ? parts[teamIndex + 1] : undefined;
  const teamKey = key && /^[A-Za-z0-9]{1,10}$/.test(key) ? key.toUpperCase() : null;
  return { url: `https://linear.app${url.pathname}`.replace(/\/$/, ""), workspace, teamKey };
}

/** "team/project", or a vercel.com URL to the project. */
export function parseVercel(raw: string): VercelLink | null {
  const value = raw.trim();
  if (!value) return null;
  const short = value.match(/^([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+)$/);
  if (short && !value.includes(".com")) return { team: short[1]!, project: short[2]! };
  const url = asUrl(value);
  if (!url || !hostIs(url, "vercel.com")) return null;
  const [team, project] = url.pathname.split("/").filter(Boolean);
  if (!team || !project || !NAME.test(team) || !NAME.test(project)) return null;
  return { team, project };
}

function parseHostUrl(raw: string, hosts: string[]): string | null {
  const url = asUrl(raw.trim());
  if (!url || !hostIs(url, ...hosts)) return null;
  url.protocol = "https:";
  return url.toString();
}

export const parseSlack = (raw: string) => parseHostUrl(raw, ["slack.com"]);
export const parseNotion = (raw: string) => parseHostUrl(raw, ["notion.so", "notion.site", "notion.com"]);

const HINTS: Record<ToolKind, string> = {
  github: "Use owner/repo or a github.com link.",
  linear: "Paste a linear.app link to the team or project.",
  vercel: "Use team/project or a vercel.com link.",
  slack: "Paste a slack.com link to the channel.",
  notion: "Paste a notion.so link.",
};

export type LinksParseResult = {
  links: ProjectLinks;
  meta: ProjectLinksMeta;
  errors: Partial<Record<ToolKind, string>>;
};

/** Form input → links. Blank fields clear that tool; bad ones are reported. */
export function normalizeLinks(input: ProjectLinksMeta): LinksParseResult {
  const links: ProjectLinks = { ...EMPTY_LINKS };
  const meta: ProjectLinksMeta = {};
  const errors: Partial<Record<ToolKind, string>> = {};
  for (const kind of TOOL_KINDS) {
    const raw = (input[kind] ?? "").trim();
    if (!raw) continue;
    if (raw.length > 500) {
      errors[kind] = "That link is too long.";
      continue;
    }
    switch (kind) {
      case "github": {
        const v = parseGithub(raw);
        if (v) {
          links.github = v;
          meta.github = `${v.owner}/${v.repo}`;
        } else errors.github = HINTS.github;
        break;
      }
      case "linear": {
        const v = parseLinear(raw);
        if (v) {
          links.linear = v;
          meta.linear = v.url;
        } else errors.linear = HINTS.linear;
        break;
      }
      case "vercel": {
        const v = parseVercel(raw);
        if (v) {
          links.vercel = v;
          meta.vercel = `${v.team}/${v.project}`;
        } else errors.vercel = HINTS.vercel;
        break;
      }
      case "slack": {
        const v = parseSlack(raw);
        if (v) {
          links.slack = v;
          meta.slack = v;
        } else errors.slack = HINTS.slack;
        break;
      }
      case "notion": {
        const v = parseNotion(raw);
        if (v) {
          links.notion = v;
          meta.notion = v;
        } else errors.notion = HINTS.notion;
        break;
      }
    }
  }
  return { links, meta, errors };
}

/** A saved event's meta → links (anything unreadable is dropped). */
export function parseLinksMeta(meta: unknown): { links: ProjectLinks; meta: ProjectLinksMeta } {
  if (!meta || typeof meta !== "object") return { links: { ...EMPTY_LINKS }, meta: {} };
  const record = meta as Record<string, unknown>;
  const input: ProjectLinksMeta = {};
  for (const kind of TOOL_KINDS) {
    if (typeof record[kind] === "string") input[kind] = record[kind] as string;
  }
  const { links, meta: clean } = normalizeLinks(input);
  return { links, meta: clean };
}

export function hasAnyLink(links: ProjectLinks): boolean {
  return TOOL_KINDS.some((kind) => links[kind] !== null);
}

export type ToolButton = { kind: ToolKind; label: string; href: string };

/** One button per linked tool, in a fixed order. */
export function toolButtons(links: ProjectLinks): ToolButton[] {
  const out: ToolButton[] = [];
  if (links.github) {
    out.push({ kind: "github", label: "GitHub", href: `https://github.com/${links.github.owner}/${links.github.repo}` });
  }
  if (links.linear) out.push({ kind: "linear", label: "Linear", href: links.linear.url });
  if (links.vercel) {
    out.push({ kind: "vercel", label: "Vercel", href: `https://vercel.com/${links.vercel.team}/${links.vercel.project}` });
  }
  if (links.slack) out.push({ kind: "slack", label: "Slack", href: links.slack });
  if (links.notion) out.push({ kind: "notion", label: "Notion", href: links.notion });
  return out;
}

// ── What the tools say ──────────────────────────────────────────────────────

export type GithubPull = { number: number; title: string; url: string };
export type GithubSignals = {
  /** Open PRs where your review is requested. */
  reviewRequested: GithubPull[];
  /** Your open PRs with changes requested. */
  changesRequested: GithubPull[];
  /** Your open PRs, any state. */
  myOpen: number;
};

export type LinearIssue = {
  identifier: string;
  title: string;
  url: string;
  /** YYYY-MM-DD or null. */
  dueDate: string | null;
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number;
  /** backlog | unstarted | started | triage */
  stateType: string;
  inActiveCycle: boolean;
};
export type LinearSignals = {
  /** Your open issues (not done or canceled) in the linked team. */
  assigned: LinearIssue[];
  /** Link to your assigned issues in Linear. */
  myIssuesUrl: string;
};

export type VercelDeploy = {
  /** READY | ERROR | BUILDING | QUEUED | INITIALIZING | CANCELED */
  state: string;
  createdAt: number;
  inspectorUrl: string | null;
};
export type VercelSignals = { latestProduction: VercelDeploy | null };

export type ToolSignals = {
  github?: GithubSignals | null;
  linear?: LinearSignals | null;
  vercel?: VercelSignals | null;
};

export type NeedLine = {
  kind: ToolKind;
  /** Full line for a list: "2 PRs wait for your review". */
  text: string;
  /** Short form for a headline: "2 reviews wait on you". */
  short: string;
  href: string;
  urgent: boolean;
};

export function agoLabel(thenMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - thenMs) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function localYmd(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

/** Linear issues that need you now: overdue or due today, or urgent. */
export function pressingIssues(issues: LinearIssue[], now: Date): LinearIssue[] {
  const today = localYmd(now);
  return issues
    .filter((issue) => (issue.dueDate !== null && issue.dueDate <= today) || issue.priority === 1)
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.priority - b.priority);
}

/** Issues on your plate now: in the active cycle, or already started. */
export function currentIssues(issues: LinearIssue[]): LinearIssue[] {
  return issues.filter((issue) => issue.inActiveCycle || issue.stateType === "started");
}

/**
 * What in a project's tools waits on you, most pressing first. Quiet when
 * nothing does: a ready deploy, no review requests and no due issues add
 * nothing.
 */
export function needsForProject(links: ProjectLinks, signals: ToolSignals, now: Date): NeedLine[] {
  const lines: NeedLine[] = [];
  const nowMs = now.getTime();

  const deploy = signals.vercel?.latestProduction;
  if (links.vercel && deploy && deploy.state === "ERROR") {
    lines.push({
      kind: "vercel",
      text: `Production deploy failed ${agoLabel(deploy.createdAt, nowMs)}`,
      short: "production deploy failed",
      href: deploy.inspectorUrl ?? `https://vercel.com/${links.vercel.team}/${links.vercel.project}`,
      urgent: true,
    });
  }

  const gh = signals.github;
  if (links.github && gh) {
    const repoUrl = `https://github.com/${links.github.owner}/${links.github.repo}`;
    const reviews = gh.reviewRequested.length;
    if (reviews === 1) {
      const pr = gh.reviewRequested[0]!;
      lines.push({
        kind: "github",
        text: `Review #${pr.number}: ${pr.title}`,
        short: "a review waits on you",
        href: pr.url,
        urgent: false,
      });
    } else if (reviews > 1) {
      lines.push({
        kind: "github",
        text: `${reviews} PRs wait for your review`,
        short: `${reviews} reviews wait on you`,
        href: `${repoUrl}/pulls?q=${encodeURIComponent("is:pr is:open review-requested:@me")}`,
        urgent: false,
      });
    }
    for (const pr of gh.changesRequested.slice(0, 2)) {
      lines.push({
        kind: "github",
        text: `Changes requested on #${pr.number}: ${pr.title}`,
        short: "changes requested on your PR",
        href: pr.url,
        urgent: false,
      });
    }
  }

  const linear = signals.linear;
  if (links.linear && linear) {
    const pressing = pressingIssues(linear.assigned, now);
    const today = localYmd(now);
    for (const issue of pressing.slice(0, 2)) {
      const when =
        issue.dueDate === null ? "urgent" : issue.dueDate < today ? "overdue" : "due today";
      lines.push({
        kind: "linear",
        text: `${issue.identifier} ${when}: ${issue.title}`,
        short: `${issue.identifier} ${when}`,
        href: issue.url,
        urgent: issue.dueDate !== null && issue.dueDate < today,
      });
    }
    const rest = currentIssues(linear.assigned).filter((issue) => !pressing.includes(issue));
    if (rest.length > 0) {
      lines.push({
        kind: "linear",
        text: `${plural(rest.length, "Linear issue")} on your plate this cycle`,
        short: `${plural(rest.length, "issue")} this cycle`,
        href: linear.myIssuesUrl,
        urgent: false,
      });
    }
  }

  return lines.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

/** Calm status lines for the project page (shown whether or not anything needs you). */
export function statusLines(links: ProjectLinks, signals: ToolSignals, now: Date): { kind: ToolKind; text: string }[] {
  const out: { kind: ToolKind; text: string }[] = [];
  const deploy = signals.vercel?.latestProduction;
  if (links.vercel && signals.vercel) {
    if (!deploy) out.push({ kind: "vercel", text: "No production deploys yet" });
    else if (deploy.state === "READY") {
      out.push({ kind: "vercel", text: `Production deploy ready ${agoLabel(deploy.createdAt, now.getTime())}` });
    } else if (deploy.state !== "ERROR") {
      out.push({ kind: "vercel", text: `Production deploy ${deploy.state.toLowerCase()}` });
    }
  }
  if (links.github && signals.github) {
    const mine = signals.github.myOpen;
    const reviews = signals.github.reviewRequested.length;
    out.push({
      kind: "github",
      text:
        mine === 0 && reviews === 0
          ? "No open PRs of yours, no reviews waiting"
          : `${plural(mine, "open PR")} of yours${reviews === 0 ? ", no reviews waiting" : ""}`,
    });
  }
  if (links.linear && signals.linear) {
    const n = signals.linear.assigned.length;
    out.push({
      kind: "linear",
      text: n === 0 ? "No open Linear issues assigned to you" : `${plural(n, "open Linear issue")} assigned to you`,
    });
  }
  return out;
}

export type ProjectNeeds = { projectId: string; name: string; lines: NeedLine[] };

/** For you headline: "Dash: production deploy failed" / "Dash and Move: 4 things wait on you". */
export function needsHeadline(projects: ProjectNeeds[]): string | null {
  const withLines = projects.filter((p) => p.lines.length > 0);
  if (withLines.length === 0) return null;
  const total = withLines.reduce((sum, p) => sum + p.lines.length, 0);
  if (withLines.length === 1) {
    const only = withLines[0]!;
    return only.lines.length === 1
      ? `${only.name}: ${only.lines[0]!.short}`
      : `${only.name}: ${only.lines[0]!.short} +${only.lines.length - 1}`;
  }
  return `${withLines.map((p) => p.name).join(" and ")}: ${total} things wait on you`;
}
