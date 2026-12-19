import { describe, expect, it } from "vitest";
import {
  EMPTY_LINKS,
  needsForProject,
  needsHeadline,
  normalizeLinks,
  parseGithub,
  parseLinear,
  parseLinksMeta,
  parseVercel,
  statusLines,
  toolButtons,
  type LinearIssue,
  type ProjectLinks,
} from "@/lib/project-tools";

const now = new Date(2026, 11, 19, 12, 0, 0);

function issue(over: Partial<LinearIssue>): LinearIssue {
  return {
    identifier: "DAS-1",
    title: "Fix login",
    url: "https://linear.app/connectdash/issue/DAS-1",
    dueDate: null,
    priority: 3,
    stateType: "unstarted",
    inActiveCycle: false,
    ...over,
  };
}

const links: ProjectLinks = {
  ...EMPTY_LINKS,
  github: { owner: "troy", repo: "dash" },
  linear: { url: "https://linear.app/connectdash/team/DAS/active", workspace: "connectdash", teamKey: "DAS" },
  vercel: { team: "troys-team", project: "dash-web" },
};

describe("parsing links", () => {
  it("reads GitHub repos from owner/repo or a URL", () => {
    expect(parseGithub("troy/dash")).toEqual({ owner: "troy", repo: "dash" });
    expect(parseGithub("https://github.com/troy/dash/pulls")).toEqual({ owner: "troy", repo: "dash" });
    expect(parseGithub("git@github.com:troy/dash.git")).toBeNull();
    expect(parseGithub("https://gitlab.com/troy/dash")).toBeNull();
  });

  it("reads the Linear workspace and team key", () => {
    expect(parseLinear("https://linear.app/connectdash/team/das/active")).toEqual({
      url: "https://linear.app/connectdash/team/das/active",
      workspace: "connectdash",
      teamKey: "DAS",
    });
    expect(parseLinear("linear.app/connectdash/project/launch-abc")?.teamKey).toBeNull();
    expect(parseLinear("https://evil.com/connectdash")).toBeNull();
  });

  it("reads Vercel team/project", () => {
    expect(parseVercel("https://vercel.com/troys-team/dash-web/deployments")).toEqual({
      team: "troys-team",
      project: "dash-web",
    });
    expect(parseVercel("troys-team/dash-web")).toEqual({ team: "troys-team", project: "dash-web" });
  });

  it("reports bad fields and clears blank ones", () => {
    const result = normalizeLinks({ github: "nope", slack: "https://dash.slack.com/archives/C1", notion: "" });
    expect(result.errors.github).toBeTruthy();
    expect(result.links.slack).toBe("https://dash.slack.com/archives/C1");
    expect(result.meta).toEqual({ slack: "https://dash.slack.com/archives/C1" });
  });

  it("only accepts Slack and Notion on their own hosts", () => {
    expect(normalizeLinks({ slack: "https://slack.evil.com/x" }).errors.slack).toBeTruthy();
    expect(normalizeLinks({ notion: "https://www.notion.so/skydio/Plan-123" }).links.notion).toContain("notion.so");
  });

  it("survives junk in saved meta", () => {
    expect(parseLinksMeta({ github: 5, vercel: "a/b" }).links.vercel).toEqual({ team: "a", project: "b" });
    expect(parseLinksMeta(null).links).toEqual(EMPTY_LINKS);
  });

  it("makes one button per linked tool", () => {
    expect(toolButtons(links).map((b) => b.href)).toEqual([
      "https://github.com/troy/dash",
      "https://linear.app/connectdash/team/DAS/active",
      "https://vercel.com/troys-team/dash-web",
    ]);
  });
});

describe("needs you", () => {
  it("stays quiet when nothing waits", () => {
    const lines = needsForProject(
      links,
      {
        github: { reviewRequested: [], changesRequested: [], myOpen: 2 },
        linear: { assigned: [issue({})], myIssuesUrl: "https://linear.app/connectdash/my-issues/assigned" },
        vercel: { latestProduction: { state: "READY", createdAt: now.getTime() - 3_600_000, inspectorUrl: null } },
      },
      now,
    );
    expect(lines).toEqual([]);
  });

  it("puts a failed deploy first, then reviews and due issues", () => {
    const lines = needsForProject(
      links,
      {
        github: {
          reviewRequested: [
            { number: 4, title: "Onboarding", url: "https://github.com/troy/dash/pull/4" },
            { number: 5, title: "Billing", url: "https://github.com/troy/dash/pull/5" },
          ],
          changesRequested: [],
          myOpen: 1,
        },
        linear: {
          assigned: [
            issue({ identifier: "DAS-2", dueDate: "2026-12-18" }),
            issue({ identifier: "DAS-3", inActiveCycle: true }),
            issue({ identifier: "DAS-4", stateType: "started" }),
            issue({ identifier: "DAS-5", stateType: "backlog" }),
          ],
          myIssuesUrl: "https://linear.app/connectdash/my-issues/assigned",
        },
        vercel: { latestProduction: { state: "ERROR", createdAt: now.getTime() - 20 * 60_000, inspectorUrl: "https://vercel.com/x" } },
      },
      now,
    );
    expect(lines.map((l) => l.text)).toEqual([
      "Production deploy failed 20 min ago",
      "DAS-2 overdue: Fix login",
      "2 PRs wait for your review",
      "2 Linear issues on your plate this cycle",
    ]);
  });

  it("ignores signals for tools the project isn't linked to", () => {
    const lines = needsForProject(
      { ...EMPTY_LINKS },
      { vercel: { latestProduction: { state: "ERROR", createdAt: 0, inspectorUrl: null } } },
      now,
    );
    expect(lines).toEqual([]);
  });

  it("writes headlines for one or several projects", () => {
    const line = { kind: "vercel" as const, text: "x", short: "production deploy failed", href: "https://x", urgent: true };
    expect(needsHeadline([])).toBeNull();
    expect(needsHeadline([{ projectId: "1", name: "Dash", lines: [line] }])).toBe("Dash: production deploy failed");
    expect(needsHeadline([{ projectId: "1", name: "Dash", lines: [line, line] }])).toBe("Dash: production deploy failed +1");
    expect(
      needsHeadline([
        { projectId: "1", name: "Dash", lines: [line] },
        { projectId: "2", name: "Move", lines: [line, line] },
      ]),
    ).toBe("Dash and Move: 3 things wait on you");
  });

  it("gives calm status lines", () => {
    const lines = statusLines(
      links,
      {
        github: { reviewRequested: [], changesRequested: [], myOpen: 0 },
        vercel: { latestProduction: { state: "READY", createdAt: now.getTime() - 2 * 3_600_000, inspectorUrl: null } },
      },
      now,
    );
    expect(lines.map((l) => l.text)).toEqual([
      "Production deploy ready 2 h ago",
      "No open PRs of yours, no reviews waiting",
    ]);
  });
});
