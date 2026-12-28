// The next step of each project in Now (or of one project), with its open
// slots, its booked time and whether a timer is on it. Composes services
// only; cosmetic, so it never throws.

import "server-only";
import { BOOK_DAYS_AHEAD, openSlots, type OpenSlot } from "@/lib/life-budget";
import { isWorkingHours } from "@/lib/phone-nudges";
import { boardSectionOf } from "@/lib/projects";
import { STEP_MINUTES, orderForPush, type NextStepView, type StepSlot } from "@/lib/project-steps";
import { listCalendarItems } from "@/lib/services/calendar";
import { listBoardProjects, type BoardProjectCard } from "@/lib/services/projects";
import { noteStillOpen } from "@/lib/next-time";
import { listNextTimeNotes } from "@/lib/services/next-time";
import { listRestDays } from "@/lib/services/streaks";
import { getRunningEntry } from "@/lib/services/time";
import { loadWorkTaskTest } from "@/lib/services/work-hours";

const timeLabel = (at: Date) =>
  at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

const toSlots = (slots: OpenSlot[]): StepSlot[] =>
  slots.map((slot) => ({ iso: slot.startsAt.toISOString(), label: timeLabel(slot.startsAt) }));

export type ProjectStepRow = { project: BoardProjectCard; view: NextStepView };

/** Now projects, the one that needs a push first. Pass `projectId` for just that one, whatever its status. */
export async function loadNextSteps(
  userId: string,
  now: Date,
  options: { projectId?: string } = {},
): Promise<ProjectStepRow[]> {
  try {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(from);
    to.setDate(to.getDate() + BOOK_DAYS_AHEAD);
    const [board, items, restDays, running, isWork, nextTime] = await Promise.all([
      listBoardProjects(userId),
      listCalendarItems(userId, { from, to }),
      listRestDays(userId, from),
      getRunningEntry(userId),
      loadWorkTaskTest(userId),
      listNextTimeNotes(userId),
    ]);
    const projects = board.filter((project) =>
      options.projectId ? project.id === options.projectId : boardSectionOf(project.status) === "now",
    );
    const live = items.filter((item) => !item.allDay && item.status !== "cancelled");
    const slotsFor = (work: boolean) => toSlots(openSlots(live, now, restDays, STEP_MINUTES, work));
    const own = slotsFor(false);

    const rows = projects.map((project): ProjectStepRow => {
      const step = project.nextStep;
      const block = live
        .filter(
          (item) =>
            item.endsAt > now &&
            ((item.sourceTool === "do" && step?.kind === "do" && item.sourceRefId === step.id) ||
              (item.sourceTool === "project" && item.sourceRefId === project.id)),
        )
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
      const work = isWork({ id: step?.id ?? "", title: step?.title, projectId: project.id });
      return {
        project,
        view: {
          projectId: project.id,
          projectName: project.name,
          step,
          others: project.otherSteps,
          slots: work ? slotsFor(true) : own,
          booked: block ? timeLabel(block.startsAt) : null,
          running: Boolean(
            running && (running.projectId === project.id || (step?.kind === "do" && running.doItemId === step.id)),
          ),
          workLater: work && !isWorkingHours(now),
          pickUp: noteStillOpen(nextTime.get(project.id), project.lastWorkedAt),
        },
      };
    });
    const settled = new Set(rows.filter(({ view }) => view.booked || view.running || view.workLater).map((row) => row.project.id));
    const order = orderForPush(projects, now, settled).map((project) => project.id);
    return rows.sort((a, b) => order.indexOf(a.project.id) - order.indexOf(b.project.id));
  } catch (error) {
    console.error("[project-steps] load failed", error);
    return [];
  }
}
