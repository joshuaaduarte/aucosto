import { PageHeader } from "@/components/ui";
import { NOW_LIMIT, groupBoard, lookAgainLabel } from "@/lib/projects";
import { seasonStartDate, seasonStatus, suggestNextSeason } from "@/lib/project-season";
import { getProjectMinutesSince, getSeason, listBoardProjects } from "@/lib/services/projects";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { SeasonWrap, type SeasonCandidate, type SeasonNowRow } from "./season-wrap";

export const dynamic = "force-dynamic";

export default async function SeasonPage() {
  const userId = await resolveActiveUserId();
  const now = new Date();
  const [season, projects] = await Promise.all([getSeason(userId), listBoardProjects(userId)]);
  const status = season ? seasonStatus(season, now) : null;
  const minutes = season ? await getProjectMinutesSince(userId, seasonStartDate(season)) : new Map<string, number>();
  const groups = groupBoard(projects);

  const nowRows: SeasonNowRow[] = groups.now.map((project) => ({
    id: project.id,
    name: project.name,
    nextAction: project.nextAction,
    minutes: minutes.get(project.id) ?? 0,
    budgetMinutes:
      project.timeBudgetMinutes && status ? project.timeBudgetMinutes * status.weeks : null,
  }));

  const candidates: SeasonCandidate[] = [
    ...groups.parked
      .map((project) => {
        const due = project.targetDate ? project.targetDate.getTime() <= now.getTime() : false;
        return {
          id: project.id,
          name: project.name,
          where: "Parked",
          note: lookAgainLabel(project.targetDate, now),
          due,
        };
      })
      .sort((a, b) => Number(b.due) - Number(a.due)),
    ...groups.shelf.map((project) => ({
      id: project.id,
      name: project.name,
      where: "Idea",
      note: null,
      due: false,
    })),
  ];

  const next = suggestNextSeason(season, now);
  // No season yet: set one. Mid-season: adjust it (saving a "next" season
  // now would end this one early). Near the end: start the next one.
  const formMode: "set" | "edit" | "next" = !status ? "set" : status.wrapDue ? "next" : "edit";

  return (
    <div className="space-y-6">
      <PageHeader
        title={status ? status.season.name : "Set your season"}
        eyebrow={status ? "Season" : undefined}
        backHref="/app/projects"
        backLabel="Projects"
        subtitle={
          status
            ? `${status.label}. ${status.timing}.${status.wrapDue ? " Time to wrap it up: finish, keep or park each project, then pick what's next." : ""}`
            : `A season is the 5 or 6 weeks your ${NOW_LIMIT} Now projects are chosen for. At its end, each one is finished, kept on purpose, or parked.`
        }
      />

      <SeasonWrap
        nowRows={nowRows}
        candidates={candidates}
        freeSlots={Math.max(0, NOW_LIMIT - groups.now.length)}
        formMode={formMode}
        suggestedName={formMode === "edit" ? season!.name : formMode === "next" ? "" : "This season"}
        suggestedStart={formMode === "edit" ? season!.start : next.start}
        suggestedEnd={formMode === "edit" ? season!.end : next.end}
        lookAgainDefault={next.start}
      />
    </div>
  );
}
