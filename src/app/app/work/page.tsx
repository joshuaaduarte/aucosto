import { PageHeader, Segmented } from "@/components/ui";
import { resolveActiveUserId } from "@/lib/viewer-context";
import {
  getOrCreateDefaultWorkspace,
  listWorkspaces,
  getReview,
  listAreas,
  listCoworkerCandidates,
  listMeetings,
  listNotes,
  listPeople,
  listProjects,
  listTasks,
  listUnlinkedProjectOptions,
} from "@/lib/services/work";
import { jobPhase } from "@/lib/job-switch";
import { localDayKey } from "@/lib/plan-baseline";
import { getJobSwitch } from "@/lib/services/job-switch";
import { workDayKey, workWeekKey } from "@/lib/work";
import { buildNameMaps } from "./_components/ui";
import { JobSwitchSection } from "./_components/job-switch-section";
import { SetupSection } from "./_components/setup-section";
import { TodaySection } from "./_components/today-section";
import { ProjectsSection } from "./_components/projects-section";
import { AreasSection } from "./_components/areas-section";
import { PeopleSection } from "./_components/people-section";
import { MeetingsSection } from "./_components/meetings-section";
import { NotesSection } from "./_components/notes-section";
import { ReviewSection } from "./_components/review-section";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "today", label: "Today" },
  { id: "projects", label: "Projects" },
  { id: "areas", label: "Areas" },
  { id: "people", label: "People" },
  { id: "meetings", label: "Meetings" },
  { id: "notes", label: "Notes" },
  { id: "review", label: "Review" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default async function WorkPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; job?: string }>;
}) {
  const { tab: rawTab, job: rawJob } = await searchParams;
  const tab: TabId = TABS.some((t) => t.id === rawTab) ? (rawTab as TabId) : "today";

  const userId = await resolveActiveUserId();
  const [current, jobSwitch] = await Promise.all([getOrCreateDefaultWorkspace(userId), getJobSwitch(userId)]);
  // `?job=<id>` looks back at another job's workspace.
  const workspaces = await listWorkspaces(userId);
  const workspace = workspaces.find((row) => row.id === rawJob) ?? current;

  if (!workspace) {
    return (
      <div className="space-y-3">
        <PageHeader title="Work" />
        <p className="callout text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
          Work couldn&apos;t load just now. Pull to refresh or try again in a minute.
        </p>
      </div>
    );
  }

  const today = new Date();
  const [areas, projects, people, meetings, tasks, notes, shutdown, weekly, candidates, projectOptions] =
    await Promise.all([
      listAreas(userId, workspace.id),
      listProjects(userId, workspace.id),
      listPeople(userId, workspace.id),
      listMeetings(userId, workspace.id),
      listTasks(userId, workspace.id),
      listNotes(userId, workspace.id),
      getReview(userId, workspace.id, "shutdown", workDayKey(today)),
      getReview(userId, workspace.id, "weekly", workWeekKey(today)),
      listCoworkerCandidates(userId, workspace.id, workspace.name),
      listUnlinkedProjectOptions(userId, workspace.id),
    ]);
  const isPast = workspace.id !== current?.id;
  const jobQuery = isPast ? `job=${workspace.id}` : "";
  const tabHref = (id: TabId) => {
    const query = [id === "today" ? "" : `tab=${id}`, jobQuery].filter(Boolean).join("&");
    return query ? `/app/work?${query}` : "/app/work";
  };
  const switchStarted = jobSwitch ? jobPhase(jobSwitch, localDayKey(today)) === "started" : false;
  const maps = buildNameMaps(areas, projects, people, meetings);
  const isEmptyWorkspace =
    areas.length === 0 &&
    projects.length === 0 &&
    people.length === 0 &&
    meetings.length === 0 &&
    tasks.length === 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Work" eyebrow={isPast ? `${workspace.name} (past job)` : workspace.name} subtitle={workspace.description || undefined} />

      <Segmented
        className="fade-in-delay-1"
        aria-label="Work sections"
        value={tab}
        options={TABS.map((t) => ({
          value: t.id,
          label: t.label,
          href: tabHref(t.id),
        }))}
      />

      <div className="fade-in-delay-2">
        {tab === "today" && isEmptyWorkspace ? (
          <SetupSection workspace={workspace} candidates={candidates} projectOptions={projectOptions} />
        ) : null}
        {tab === "today" && !isEmptyWorkspace && (
          <TodaySection
            workspace={workspace}
            tasks={tasks}
            meetings={meetings}
            shutdown={shutdown}
            maps={maps}
            today={today}
          />
        )}
        {tab === "projects" && (
          <ProjectsSection
            workspace={workspace}
            projects={projects}
            areas={areas}
            tasks={tasks}
            notes={notes}
            maps={maps}
            today={today}
            linkOptions={projectOptions}
          />
        )}
        {tab === "areas" && (
          <AreasSection workspace={workspace} areas={areas} projects={projects} tasks={tasks} />
        )}
        {tab === "people" && (
          <PeopleSection
            workspace={workspace}
            people={people}
            tasks={tasks}
            candidates={candidates}
          />
        )}
        {tab === "meetings" && (
          <MeetingsSection
            workspace={workspace}
            meetings={meetings}
            people={people}
            tasks={tasks}
            maps={maps}
          />
        )}
        {tab === "notes" && <NotesSection workspace={workspace} notes={notes} maps={maps} />}
        {tab === "review" && (
          <ReviewSection
            workspace={workspace}
            areas={areas}
            projects={projects}
            tasks={tasks}
            notes={notes}
            weekly={weekly}
            maps={maps}
            today={today}
          />
        )}
      </div>

      <JobSwitchSection
        current={current?.name ?? workspace.name}
        // Once it has started, the switch is done: the form is for the next one.
        change={switchStarted ? null : jobSwitch}
        others={workspaces
          .filter((row) => row.id !== workspace.id)
          .map((row) => ({ name: row.name, href: row.id === current?.id ? "/app/work" : `/app/work?job=${row.id}` }))}
      />
    </div>
  );
}
