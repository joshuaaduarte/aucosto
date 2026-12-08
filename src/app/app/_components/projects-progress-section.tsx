import Link from "next/link";
import { NOW_LIMIT, formatBudgetMinutes, groupBoard } from "@/lib/projects";

export type HubProject = {
  id: string;
  name: string;
  status: string;
  nextAction: string | null;
  weekMinutes: number;
  timeBudgetMinutes: number | null;
  lastWorkedAt: Date | null;
};

const WEEK_MS = 7 * 86_400_000;

/** One plain line on what a Now project needs, or null when it's moving. */
export function hubProjectNudge(project: HubProject, nowMs: number): string | null {
  if (!project.nextAction) return "No next step yet";
  if (!project.lastWorkedAt || nowMs - project.lastWorkedAt.getTime() > WEEK_MS) {
    return "No time in 7 days";
  }
  return null;
}

// Hub module: the projects in Now (max three), each with its next step and
// this week's hours against its budget. Hidden when Now is empty.
export function ProjectsProgressSection({
  projects,
  nowMs,
}: {
  projects: HubProject[];
  nowMs: number;
}) {
  const now = groupBoard(projects).now;
  if (now.length === 0) return null;
  const shown = now.slice(0, NOW_LIMIT);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p
          className="text-[0.6875rem] font-semibold uppercase tracking-wider"
          style={{ color: "var(--text-faint)" }}
        >
          Projects in Now
        </p>
        <Link
          href="/app/projects"
          className="text-[0.75rem] font-medium hover:underline"
          style={{ color: "var(--text-muted)" }}
        >
          {now.length > NOW_LIMIT ? `${now.length} in Now, sort them →` : "All projects →"}
        </Link>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {shown.map((project) => {
          const budget = project.timeBudgetMinutes && project.timeBudgetMinutes > 0 ? project.timeBudgetMinutes : null;
          const pct = budget ? Math.min(100, Math.round((project.weekMinutes / budget) * 100)) : 0;
          const nudge = hubProjectNudge(project, nowMs);
          return (
            <Link
              key={project.id}
              href={`/app/projects/${project.id}`}
              className="rounded-md border p-3 transition-colors hover:bg-bg-hover"
              style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="min-w-0 truncate text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                  {project.name}
                </p>
                <span className="shrink-0 tabular text-[0.72rem]" style={{ color: "var(--text-faint)" }}>
                  {formatBudgetMinutes(project.weekMinutes) || "0h"}
                  {budget ? ` / ${formatBudgetMinutes(budget)}` : ""}
                </span>
              </div>
              {budget ? (
                <div className="mt-2 h-[5px] overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${project.weekMinutes > 0 ? Math.max(3, pct) : 0}%`, background: "var(--accent)" }}
                  />
                </div>
              ) : null}
              <p
                className="mt-1.5 truncate text-[0.75rem]"
                style={{ color: nudge ? "var(--accent)" : "var(--text-muted)" }}
              >
                {project.nextAction ? `▸ ${project.nextAction}` : nudge}
              </p>
              {project.nextAction && nudge ? (
                <p className="text-[0.7rem]" style={{ color: "var(--text-faint)" }}>
                  {nudge}
                </p>
              ) : null}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// Hub card shown only in a season's last days (or once it has ended): one
// tap to the wrap-up screen. Sits beside the weekly review card, outside "More".
export function SeasonWrapCard({ season }: { season: { name: string; timing: string; wrapDue: boolean } | null }) {
  if (!season?.wrapDue) return null;
  return (
    <Link
      href="/app/projects/season"
      className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 hover:underline"
      style={{ background: "var(--accent-tint)", color: "var(--text)" }}
    >
      <span className="text-[0.875rem]">
        <span className="font-semibold">{season.name}</span>
        <span style={{ color: "var(--text-muted)" }}> · {season.timing}. Wrap up the season and pick the next three.</span>
      </span>
      <span aria-hidden className="text-[0.875rem] font-medium">→</span>
    </Link>
  );
}
