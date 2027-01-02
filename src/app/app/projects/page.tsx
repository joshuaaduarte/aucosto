import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  NOW_LIMIT,
  boardStatusMeta,
  defaultProjectColor,
  formatBudgetMinutes,
  formatLastWorkedShort,
  lookAgainLabel,
} from "@/lib/projects";
import Link from "@/components/app-link";
import { weekStart } from "@/lib/life-budget";
import { loadNextSteps } from "@/lib/project-steps-data";
import { progressLine } from "@/lib/project-steps";
import { seasonStatus } from "@/lib/project-season";
import {
  getSeason,
  getWeekAllocation,
  listAreas,
  listBoardProjects,
} from "@/lib/services/projects";
import { listRestDays } from "@/lib/services/streaks";
import { getWorkspaceNamesByProjectId } from "@/lib/services/work";
import { NewProjectSheet } from "./_components/new-project-sheet";
import { PageAddButton } from "../_components/page-add-button";
import { PageHeader, Segmented } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { ProjectList } from "./_components/project-list";
import { TimelineSection } from "./_components/timeline-section";
import type { ProjectCardView } from "./_components/project-card";
import type { AllocationSegmentView } from "./_components/time-allocation-bar";

export const dynamic = "force-dynamic";

/** A parked project's targetDate is its "look again" date. */
function lookAgainFields(status: string, targetDate: Date | null, now: Date) {
  if (status !== "paused" || !targetDate) return { lookAgain: null, lookAgainDue: false };
  const day = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  return { lookAgain: lookAgainLabel(targetDate, now), lookAgainDue: day.getTime() <= now.getTime() };
}

type SeasonView = ReturnType<typeof seasonStatus> | null;

function ProjectsHeader({ season: season_ }: { season: SeasonView }) {
  return (
    <PageHeader
      title="Projects"
      actions={
        <>
          <Link
            href="/app/projects/season"
            className="btn-ghost whitespace-nowrap"
            style={season_?.wrapDue ? { color: "var(--accent-strong)" } : undefined}
          >
            {season_ ? (
              <>
                <span className="hidden sm:inline">{season_.season.name} · </span>
                <span className="sm:hidden">Season: </span>
                {season_.timing}
              </>
            ) : (
              "Set a season"
            )}
          </Link>
          <PageAddButton target="project" label="New project" />
        </>
      }
    />
  );
}

function ViewSwitch({ view }: { view: "board" | "timeline" }) {
  return (
    <Segmented
      aria-label="Project view"
      value={view}
      options={[
        { value: "board", label: "Board", href: "/app/projects" },
        { value: "timeline", label: "Timeline", href: "/app/projects?view=timeline" },
      ]}
    />
  );
}

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const userId = await resolveActiveUserId();
  const now = new Date();

  if (view === "timeline") {
    const [areas, season, timeline] = await Promise.all([
      listAreas(userId),
      getSeason(userId),
      TimelineSection({ userId, today: now.toLocaleDateString("en-CA") }),
    ]);
    return (
      <div className="space-y-6">
        <ProjectsHeader season={season ? seasonStatus(season, now) : null} />
        <ViewSwitch view="timeline" />
        {timeline}
        <NewProjectSheet areas={areas} />
      </div>
    );
  }

  const [cards, areas, allocation, workNames, season, steps, restDays] = await Promise.all([
    listBoardProjects(userId),
    listAreas(userId),
    getWeekAllocation(userId),
    getWorkspaceNamesByProjectId(userId),
    getSeason(userId),
    loadNextSteps(userId, now),
    listRestDays(userId, weekStart(now)).catch(() => new Set<string>()),
  ]);
  const season_ = season ? seasonStatus(season, now) : null;

  const views: ProjectCardView[] = cards.map((card, index) => ({
    id: card.id,
    name: card.name,
    stripColor: card.area?.color ?? defaultProjectColor(index),
    momentum: card.momentum,
    statusLine: [
      progressLine(card, now, restDays) ?? `${formatBudgetMinutes(card.weekMinutes)} this week`,
      card.daysUntilTarget !== null && card.daysUntilTarget >= 0 ? `${card.daysUntilTarget} days left` : null,
    ]
      .filter(Boolean)
      .join(" · "),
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
      <ProjectsHeader season={season_} />
      <ViewSwitch view="board" />

      <div className="fade-in-delay-1">
        <ProjectList
          projects={views}
          areas={areas}
          steps={steps.map((row) => row.view)}
          why={
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-0.5">
              <Why id="step-time" label="Why pick a time?" />
              <Why id="small-step" label="Why small steps?" />
              <Why id="active-projects" label={`Why only ${NOW_LIMIT}?`} />
            </div>
          }
          allocation={{ totalLabel: weekTotalLabel, segments: allocationSegments }}
        />
      </div>

      <NewProjectSheet areas={areas} />
    </div>
  );
}
