import { Card, PageHeader } from "@/components/ui";
import { notFound } from "next/navigation";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { boardStatusMeta, energyTypeMeta, momentumDotColor } from "@/lib/projects";
import {
  getBoardProject,
  listAreas,
} from "@/lib/services/projects";
import {
  getProjectPlan,
} from "@/lib/services/project-planning";
import { EditProjectSheet, type ProjectEditView } from "../_components/edit-project-sheet";
import { ProjectDetailBody } from "../_components/health-panel";
import { ProjectPlanSection } from "../_components/project-plan-section";
import { ProjectToolsSection } from "../_components/project-tools-section";
import { getProjectToolsView } from "@/lib/services/project-tools";
import { listProjectWorkMarks, loadWorkTaskTest } from "@/lib/services/work-hours";
import { loadNextSteps } from "@/lib/project-steps-data";
import { listDecideBy } from "@/lib/services/decide-by";
import { Why } from "@/components/ui/why";
import { DecideByCard } from "../_components/decide-by";
import { listProjectTimelines } from "@/lib/services/project-timeline";
import { ProjectTimelineCard } from "../_components/project-timeline";
import { listProjectTalks } from "@/lib/services/project-talks";
import { ProjectTalks } from "../_components/project-talks";
import { WorkProjectToggle } from "../_components/work-project-toggle";

export const dynamic = "force-dynamic";

function targetCountdown(days: number | null): string | null {
  if (days === null) return null;
  if (days < 0) {
    const abs = Math.abs(days);
    return `${abs} day${abs === 1 ? "" : "s"} overdue`;
  }
  if (days === 0) return "Due today";
  if (days === 1) return "1 day left";
  return `${days} days left`;
}

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const userId = await resolveActiveUserId();
  const now = new Date();

  const [detail, areas, plan, tools, isWork, workMarks, talks, steps, decideBy, timelines] = await Promise.all([
    getBoardProject(userId, id),
    listAreas(userId),
    getProjectPlan(userId, id).catch(() => null),
    getProjectToolsView(userId, id, now).catch(() => null),
    loadWorkTaskTest(userId),
    listProjectWorkMarks(userId),
    listProjectTalks(userId, now),
    loadNextSteps(userId, now, { projectId: id }),
    listDecideBy(userId),
    listProjectTimelines(userId),
  ]);
  if (!detail) notFound();

  const { project, tasks, timeEntries, health } = detail;
  const status = boardStatusMeta(project.status);
  const energy = energyTypeMeta(project.energyType);
  const countdown = targetCountdown(project.daysUntilTarget);
  const running = timeEntries.length > 0 && timeEntries[0]?.endedAt === null;
  const stripColor = project.area?.color ?? "#6366f1";
  const targetSoon = project.daysUntilTarget !== null && project.daysUntilTarget <= 7;

  const editView: ProjectEditView = {
    id: project.id,
    name: project.name,
    intent: project.intent,
    areaId: project.area?.id ?? null,
    status: project.status,
    energyType: project.energyType,
    timeBudgetHours: project.timeBudgetMinutes ? String(project.timeBudgetMinutes / 60) : "",
    targetDateValue: project.targetDate ? project.targetDate.toLocaleDateString("en-CA") : "",
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <PageHeader
          title={project.name}
          backHref="/app/projects"
          backLabel="All projects"
          subtitle={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: momentumDotColor(project.momentum) }}
                  title={project.momentum?.hint ?? status.label}
                  aria-hidden
                />
                <span style={{ color: status.color }}>{status.label}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: stripColor }} aria-hidden />
                {project.area?.name ?? "No area"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span aria-hidden>{energy.emoji}</span>
                {energy.label}
              </span>
              {countdown ? (
                <span
                  className="font-medium"
                  style={{ color: targetSoon ? "var(--accent-strong)" : "var(--text-muted)" }}
                >
                  {countdown}
                </span>
              ) : null}
            </span>
          }
          actions={<EditProjectSheet project={editView} areas={areas} />}
        />

        {project.intent ? (
          <p className="fade-in line-clamp-2 text-[0.9375rem] italic" style={{ color: "var(--text-muted)" }}>
            “{project.intent}”
          </p>
        ) : null}
      </div>

      {plan && (
        <div className="fade-in-delay-1">
          <ProjectPlanSection projectId={project.id} plan={plan} step={steps[0]?.view ?? null} />
        </div>
      )}

      <div className={plan ? "fade-in-delay-2" : "fade-in-delay-1"}>
        <ProjectDetailBody
          projectId={project.id}
          projectName={project.name}
          stripColor={stripColor}
          tasks={tasks}
          timeEntries={timeEntries}
          health={health}
          running={running}
          now={now}
        />
      </div>

      {project.status === "done" ? null : (
        <Card padding="sm" className="fade-in-delay-1">
          <ProjectTimelineCard
            project={{ id: project.id, name: project.name, stages: timelines.get(project.id) ?? [] }}
            today={now.toLocaleDateString("en-CA")}
          />
        </Card>
      )}

      <Card padding="sm" className="fade-in-delay-1">
        <DecideByCard projectId={project.id} row={decideBy.get(project.id) ?? null} why={<Why id="decide-by" />} />
      </Card>

      {/* Set up once, looked at rarely: under the work itself. */}
      {tools && (
        <div className="fade-in-delay-1">
          <ProjectToolsSection projectId={project.id} view={tools} />
        </div>
      )}

      <Card padding="sm" className="fade-in-delay-1">
        <WorkProjectToggle
          projectId={project.id}
          work={isWork({ id: "", projectId: project.id })}
          guessed={!workMarks.has(project.id)}
        />
      </Card>

      <Card padding="sm" className="fade-in-delay-1">
        <ProjectTalks
          projectId={project.id}
          talks={talks.get(project.id) ?? { goal: 0, thisWeek: 0, lastWeek: 0, recent: [] }}
        />
      </Card>
    </div>
  );
}
