import Link from "next/link";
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
      <header className="fade-in">
        <p className="text-[0.75rem] font-medium uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          <Link href="/app/projects" className="hover:underline">
            Projects
          </Link>{" "}
          · Season
        </p>
        <h1
          className="mt-1 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
          style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
        >
          {status ? status.season.name : "Set your season"}
        </h1>
        <p className="mt-2 max-w-[38rem] text-[0.95rem] leading-[1.5]" style={{ color: "var(--text-muted)" }}>
          {status
            ? `${status.label}. ${status.timing}.${status.wrapDue ? " Time to wrap it up: finish, keep or park each project, then pick what's next." : ""}`
            : `A season is the 5 or 6 weeks your ${NOW_LIMIT} Now projects are chosen for. At its end, each one is finished, kept on purpose, or parked.`}
        </p>
      </header>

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
