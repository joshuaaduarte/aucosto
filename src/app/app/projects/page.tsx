import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  boardStatusMeta,
  defaultProjectColor,
  formatBudgetMinutes,
  formatLastWorkedShort,
  lookAgainLabel,
} from "@/lib/projects";
import Link from "next/link";
import { seasonStatus } from "@/lib/project-season";
import {
  getSeason,
  getWeekAllocation,
  listAreas,
  listBoardProjects,
} from "@/lib/services/projects";
import { getWorkspaceNamesByProjectId } from "@/lib/services/work";
import { NewProjectSheet } from "./_components/new-project-sheet";
import { PageAddButton } from "../_components/page-add-button";
import { ProjectList } from "./_components/project-list";
import type { ProjectCardView } from "./_components/project-card";
import type { AllocationSegmentView } from "./_components/time-allocation-bar";

export const dynamic = "force-dynamic";

/** A parked project's targetDate is its "look again" date. */
function lookAgainFields(status: string, targetDate: Date | null, now: Date) {
  if (status !== "paused" || !targetDate) return { lookAgain: null, lookAgainDue: false };
  const day = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  return { lookAgain: lookAgainLabel(targetDate, now), lookAgainDue: day.getTime() <= now.getTime() };
}

export default async function ProjectsPage() {
  const userId = await resolveActiveUserId();
  const now = new Date();

  const [cards, areas, allocation, workNames, season] = await Promise.all([
    listBoardProjects(userId),
    listAreas(userId),
    getWeekAllocation(userId),
    getWorkspaceNamesByProjectId(userId),
    getSeason(userId),
  ]);
  const season_ = season ? seasonStatus(season, now) : null;

  const views: ProjectCardView[] = cards.map((card, index) => ({
    id: card.id,
    name: card.name,
    stripColor: card.area?.color ?? defaultProjectColor(index),
    momentum: card.momentum,
    weekMinutes: card.weekMinutes,
    weekMinutesLabel: formatBudgetMinutes(card.weekMinutes),
    lastWorkedShort: formatLastWorkedShort(card.lastWorkedAt, now),
    lastWorkedMs: card.lastWorkedAt ? card.lastWorkedAt.getTime() : 0,
    nextAction: card.nextAction,
    openTaskCount: card.openTaskCount,
    status: card.status,
    statusLabel: boardStatusMeta(card.status).label,
    dimmed: card.status === "done",
    intent: card.intent,
    areaId: card.area?.id ?? null,
    area: card.area,
    energyType: card.energyType,
    timeBudgetHours: card.timeBudgetMinutes ? String(card.timeBudgetMinutes / 60) : "",
    targetDateValue: card.targetDate ? card.targetDate.toLocaleDateString("en-CA") : "",
    workLabel: workNames.get(card.id) ?? null,
    ...lookAgainFields(card.status, card.targetDate, now),
  }));

  const total = allocation.totalMinutes;
  const allocationSegments: AllocationSegmentView[] = allocation.segments.map((segment) => ({
    projectId: segment.projectId,
    name: segment.name,
    color: segment.color,
    minutes: segment.minutes,
    label: formatBudgetMinutes(segment.minutes),
    pct: total > 0 ? (segment.minutes / total) * 100 : 0,
  }));

  const weekTotalLabel = formatBudgetMinutes(total);

  return (
    <div className="space-y-6">
      <header className="fade-in flex items-center justify-between gap-3">
        <h1
          className="text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
          style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
        >
          Projects
        </h1>
        <div className="flex items-center gap-2">
          <Link
            href="/app/projects/season"
            className="whitespace-nowrap rounded-full px-3 py-1 text-[0.75rem] font-medium hover:underline"
            style={{
              background: season_?.wrapDue ? "var(--accent-tint)" : "var(--bg-elevated)",
              color: season_?.wrapDue ? "var(--accent-strong)" : "var(--text-muted)",
              border: "1px solid var(--border)",
            }}
          >
            {season_ ? (
              <>
                <span className="hidden sm:inline">{season_.season.name} · </span>
                {season_.timing}
              </>
            ) : (
              "Set a season"
            )}
          </Link>
          <PageAddButton target="project" label="New project" />
        </div>
      </header>

      <div className="fade-in-delay-1">
        <ProjectList
          projects={views}
          areas={areas}
          allocation={{ totalLabel: weekTotalLabel, segments: allocationSegments }}
        />
      </div>

      <NewProjectSheet areas={areas} />
    </div>
  );
}
