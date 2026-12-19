// The deadlines card on Today: each project's finish date as a countdown.
//
// Why: the owner works best against a deadline someone else set (the
// last-minute science fair that went fine), so long goals with no date
// never start. A finish date in view, counted down every day, turns "some
// day" into "in 12 days". Projects in Now with no date get one plain nudge
// to set one. Parked projects are left out: their date means "look again".
//
// Pure and tested in tests/deadlines.test.ts.

import { boardSectionOf } from "./projects";

export type DeadlineProject = {
  id: string;
  name: string;
  status: string;
  targetDate: Date | null;
};

export type DeadlineRow = {
  id: string;
  name: string;
  /** Whole days until the date; negative when past. */
  days: number;
  /** "today", "tomorrow", "in 12 days", "3 days ago". */
  when: string;
  /** "Sat, Jan 2". */
  dateLabel: string;
  overdue: boolean;
};

export type DeadlinesView = {
  rows: DeadlineRow[];
  /** Projects in Now with no finish date. */
  undated: Array<{ id: string; name: string }>;
};

const DAY_MS = 86_400_000;
const HORIZON_DAYS = 365;
const OVERDUE_DAYS = 30;

function startOfDay(date: Date): Date {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS);
}

export function whenLabel(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days < 0) return `${-days} days ago`;
  if (days < 14) return `in ${days} days`;
  if (days < 60) return `in ${Math.round(days / 7)} weeks`;
  return `in ${Math.round(days / 30)} months`;
}

export function deadlinesView(projects: DeadlineProject[], now: Date): DeadlinesView {
  const rows: DeadlineRow[] = [];
  const undated: Array<{ id: string; name: string }> = [];
  for (const project of projects) {
    const section = boardSectionOf(project.status);
    if (section !== "now" && section !== "ongoing") continue;
    if (!project.targetDate) {
      if (section === "now") undated.push({ id: project.id, name: project.name });
      continue;
    }
    const days = daysBetween(now, project.targetDate);
    if (days > HORIZON_DAYS || days < -OVERDUE_DAYS) continue;
    rows.push({
      id: project.id,
      name: project.name,
      days,
      when: whenLabel(days),
      dateLabel: project.targetDate.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      overdue: days < 0,
    });
  }
  rows.sort((a, b) => a.days - b.days);
  return { rows, undated };
}

/** The For you row's title: the nearest date, or the nudge. */
export function deadlinesHeadline(view: DeadlinesView): string | null {
  const next = view.rows.find((row) => !row.overdue) ?? view.rows[0];
  if (next) {
    return next.overdue ? `${next.name} was due ${next.when}` : `${next.name} is due ${next.when}`;
  }
  if (view.undated.length > 0) {
    const first = view.undated[0]!;
    return view.undated.length === 1
      ? `${first.name} has no deadline`
      : `${view.undated.length} projects in Now have no deadline`;
  }
  return null;
}
