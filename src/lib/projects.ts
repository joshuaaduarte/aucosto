import { localDayKey } from "@/lib/plan-baseline";

// User-selectable project statuses (shown in the create/edit dropdowns and
// validated by the action-layer zod enum). "archived" is intentionally NOT
// here — archiving is a dedicated toggle, not a status you pick — but it is a
// valid stored value, so the ProjectStatus type and the label/style/normalize
// helpers below all account for it.

export const PROJECT_STATUSES = [
  "active",
  "planned",
  "waiting",
  "paused",
  "done",
] as const;

export type SelectableProjectStatus = (typeof PROJECT_STATUSES)[number];
export type ProjectStatus = SelectableProjectStatus | "archived";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  planned: "Not Started",
  waiting: "Waiting",
  paused: "On Hold",
  done: "Complete",
  archived: "Archived",
};

export type ProjectStatusStyle = {
  label: string;
  /** Text/accent color for the badge. */
  color: string;
  /** Tinted badge background. */
  bg: string;
};

export const PROJECT_STATUS_STYLES: Record<ProjectStatus, ProjectStatusStyle> = {
  active: { label: "Active", color: "#10b981", bg: "rgba(16, 185, 129, 0.12)" },
  planned: {
    label: "Not Started",
    color: "#9ca3af",
    bg: "rgba(156, 163, 175, 0.14)",
  },
  waiting: { label: "Waiting", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.14)" },
  paused: { label: "On Hold", color: "#f97316", bg: "rgba(249, 115, 22, 0.14)" },
  done: { label: "Complete", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)" },
  archived: {
    label: "Archived",
    color: "#9ca3af",
    bg: "rgba(156, 163, 175, 0.12)",
  },
};

export function projectStatusStyle(status: ProjectStatus): ProjectStatusStyle {
  return PROJECT_STATUS_STYLES[status] ?? PROJECT_STATUS_STYLES.active;
}

export function normalizeProjectStatus(
  status: string | null | undefined,
): ProjectStatus {
  switch (status) {
    case "active":
    case "planned":
    case "waiting":
    case "paused":
    case "done":
    case "archived":
      return status;
    // Board statuses, as the older hub/Do surfaces read them.
    case "exploring":
      return "planned";
    case "final_push":
    case "ongoing":
      return "active";
    default:
      return "active";
  }
}

/** Percent of linked tasks completed (0–100). Zero tasks → 0. */
export function projectProgress(doneCount: number, openCount: number): number {
  const total = doneCount + openCount;
  if (total === 0) return 0;
  return Math.round((doneCount / total) * 100);
}

// ---------------------------------------------------------------------------
// Board model (the rebuilt Projects experience)
//
// These are intentionally separate from the legacy PROJECT_STATUS_* maps above:
// the rebuilt board uses a richer status vocabulary (exploring → final push)
// and the legacy hub/Do surfaces keep working off the old normalizer. Both read
// the same Project rows; an unknown status just falls back gracefully on each
// side. Pure module — safe to import from client and server.
// ---------------------------------------------------------------------------

/**
 * How Josh runs projects (see the projects plan): at most three in Now
 * (active / final push), ongoing areas that never finish, parked projects
 * with a date to look again (paused + targetDate), an idea shelf
 * (exploring), and done.
 */
export const BOARD_STATUSES = [
  "active",
  "final_push",
  "ongoing",
  "paused",
  "exploring",
  "done",
] as const;

export type BoardStatus = (typeof BOARD_STATUSES)[number];

/** Projects that compete for the week. More than this and nothing moves. */
export const NOW_LIMIT = 3;

export function isNowStatus(status: string | null | undefined): boolean {
  const normalized = normalizeBoardStatus(status);
  return normalized === "active" || normalized === "final_push";
}

export type BoardStatusMeta = {
  value: BoardStatus;
  label: string;
  color: string;
  bg: string;
  /** One line on what the status means, for pickers. */
  hint: string;
};

const BOARD_STATUS_META: Record<BoardStatus, BoardStatusMeta> = {
  active: { value: "active", label: "Now", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)", hint: "Moving it this season (max 3)" },
  final_push: { value: "final_push", label: "Final push", color: "#f97316", bg: "rgba(249, 115, 22, 0.16)", hint: "In Now, close to done" },
  ongoing: { value: "ongoing", label: "Ongoing", color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.14)", hint: "An area of life, never finishes" },
  paused: { value: "paused", label: "Parked", color: "#9ca3af", bg: "rgba(156, 163, 175, 0.16)", hint: "Not this season; look again later" },
  exploring: { value: "exploring", label: "Idea", color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)", hint: "On the idea shelf, no pressure" },
  done: { value: "done", label: "Done", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.14)", hint: "Finished" },
};

export function normalizeBoardStatus(status: string | null | undefined): BoardStatus {
  switch (status) {
    case "exploring":
    case "active":
    case "final_push":
    case "ongoing":
    case "paused":
    case "done":
      return status;
    // Map a few legacy values onto the closest board status.
    case "planned":
      return "exploring";
    case "waiting":
      return "paused";
    case "archived":
      return "done";
    default:
      return "active";
  }
}

export function boardStatusMeta(status: string | null | undefined): BoardStatusMeta {
  return BOARD_STATUS_META[normalizeBoardStatus(status)];
}

/**
 * Would moving this project to `nextStatus` overfill Now? Only a move INTO
 * Now is checked, so editing a project already in Now never blocks — even
 * when Now is over the limit from before the limit existed.
 */
export function nowSlotError(input: {
  currentStatus: string | null | undefined;
  nextStatus: string | null | undefined;
  otherNowCount: number;
}): string | null {
  if (!isNowStatus(input.nextStatus)) return null;
  if (input.currentStatus !== undefined && input.currentStatus !== null && isNowStatus(input.currentStatus)) {
    return null;
  }
  if (input.otherNowCount < NOW_LIMIT) return null;
  return `Now already has ${input.otherNowCount} projects (the limit is ${NOW_LIMIT}). Park, finish or make one ongoing first.`;
}

export type BoardSectionKey = "now" | "ongoing" | "parked" | "shelf" | "done";

export const BOARD_SECTIONS: Array<{ key: BoardSectionKey; title: string; empty: string }> = [
  { key: "now", title: "Now", empty: "Nothing in Now. Pick up to three projects to move this season." },
  { key: "ongoing", title: "Ongoing areas", empty: "Areas of life that never finish (health, family, home) live here." },
  { key: "parked", title: "Parked", empty: "Projects you chose not to run this season." },
  { key: "shelf", title: "Idea shelf", empty: "Half-formed ideas wait here until a Now slot opens." },
  { key: "done", title: "Done", empty: "" },
];

export function boardSectionOf(status: string | null | undefined): BoardSectionKey {
  switch (normalizeBoardStatus(status)) {
    case "active":
    case "final_push":
      return "now";
    case "ongoing":
      return "ongoing";
    case "paused":
      return "parked";
    case "exploring":
      return "shelf";
    case "done":
      return "done";
  }
}

/** Projects grouped by board section, each group in the input's order. */
export function groupBoard<T extends { status: string }>(projects: T[]): Record<BoardSectionKey, T[]> {
  const groups: Record<BoardSectionKey, T[]> = { now: [], ongoing: [], parked: [], shelf: [], done: [] };
  for (const project of projects) groups[boardSectionOf(project.status)].push(project);
  return groups;
}

/** "Look again Feb 22" / "Look again today" / "Time to look again" for a parked project's date. */
export function lookAgainLabel(date: Date | null | undefined, now: Date): string | null {
  if (!date) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(date) - startOf(now)) / 86_400_000);
  if (days < 0) return "Time to look again";
  if (days === 0) return "Look again today";
  return `Look again ${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

export const ENERGY_TYPES = [
  { value: "deep", label: "Deep Work", emoji: "🧠", color: "#6366f1" },
  { value: "light", label: "Light Work", emoji: "🌤", color: "#10b981" },
  { value: "creative", label: "Creative", emoji: "🎨", color: "#ec4899" },
  { value: "admin", label: "Admin", emoji: "🗂", color: "#64748b" },
] as const;

export type EnergyType = (typeof ENERGY_TYPES)[number]["value"];

export function normalizeEnergyType(value: string | null | undefined): EnergyType {
  switch (value) {
    case "deep":
    case "light":
    case "creative":
    case "admin":
      return value;
    default:
      return "deep";
  }
}

export function energyTypeMeta(value: string | null | undefined) {
  const normalized = normalizeEnergyType(value);
  return ENERGY_TYPES.find((type) => type.value === normalized) ?? ENERGY_TYPES[0];
}

/**
 * Default colors for projects with no area assigned. Cycled by the project's
 * position in the list so even "uncategorized" projects look distinct and the
 * grid stays colorful: indigo → violet → rose → amber → emerald → sky.
 */
export const DEFAULT_PROJECT_COLORS = [
  "#6366f1", // indigo
  "#8b5cf6", // violet
  "#f43f5e", // rose
  "#f59e0b", // amber
  "#10b981", // emerald
  "#0ea5e9", // sky
] as const;

export function defaultProjectColor(index: number): string {
  const palette = DEFAULT_PROJECT_COLORS;
  const i = ((index % palette.length) + palette.length) % palette.length;
  return palette[i] ?? palette[0];
}

/** Stable, pleasant default palette for areas the user creates. */
export const AREA_COLOR_PALETTE = [
  "#6366f1",
  "#10b981",
  "#f97316",
  "#ec4899",
  "#0ea5e9",
  "#8b5cf6",
  "#f59e0b",
  "#14b8a6",
  "#ef4444",
  "#84cc16",
] as const;

// ---------------------------------------------------------------------------
// Momentum signal — the heart of the project card. Computed purely from the
// signals the rest of aucosto already tracks (logged time, target date, budget).
// ---------------------------------------------------------------------------

export type MomentumLevel = "alive" | "slowing" | "stalled";

export type Momentum = {
  level: MomentumLevel;
  emoji: string;
  label: string;
  hint: string;
} | null;

export type MomentumInput = {
  status: string;
  /** Minutes logged in the last 7 days. */
  weekMinutes: number;
  /** Minutes logged in the last 14 days. */
  twoWeekMinutes: number;
  /** Whole days until the target date (negative if past). null when no target. */
  daysUntilTarget: number | null;
  /** Budget consumed, 0–1+ (totalMinutes / timeBudgetMinutes). null when no budget. */
  budgetUsedFraction: number | null;
};

export function computeMomentum(input: MomentumInput): Momentum {
  const status = normalizeBoardStatus(input.status);
  // Only projects in Now get a pulse: finished, parked, ongoing areas and
  // shelf ideas are not supposed to be moving, so they never read "stalled".
  if (status !== "active" && status !== "final_push") return null;

  const { weekMinutes, twoWeekMinutes, daysUntilTarget, budgetUsedFraction } = input;
  const targetSoon = (days: number) =>
    daysUntilTarget !== null && daysUntilTarget <= days;
  const budgetUnder = (fraction: number) =>
    budgetUsedFraction === null || budgetUsedFraction < fraction;

  // 🔴 Stalled — no work in two weeks, or a hard deadline looming with the
  // budget barely touched.
  if (twoWeekMinutes <= 0 || (targetSoon(7) && budgetUnder(0.75))) {
    return {
      level: "stalled",
      emoji: "🔴",
      label: "Stalled",
      hint:
        twoWeekMinutes <= 0
          ? "No time logged in 2 weeks"
          : "Deadline near, barely started",
    };
  }

  // 🟡 Slowing — went quiet this week (but moved recently), or the target is
  // approaching and the budget is under half.
  if ((weekMinutes <= 0 && twoWeekMinutes > 0) || (targetSoon(14) && budgetUnder(0.5))) {
    return {
      level: "slowing",
      emoji: "🟡",
      label: "Slowing",
      hint:
        weekMinutes <= 0
          ? "Nothing logged this week"
          : "Target date approaching",
    };
  }

  // 🟡 Behind — moving, but well under the weekly hours it was given. The
  // honest read: "some time this week" isn't "on track" when the budget
  // says seven hours and the week shows forty minutes.
  if (budgetUsedFraction !== null && budgetUsedFraction < 0.5) {
    return {
      level: "slowing",
      emoji: "🟡",
      label: "Behind",
      hint: "Under half its weekly hours",
    };
  }

  // 🟢 Alive — logged time recently, on pace, with no deadline pressure.
  return {
    level: "alive",
    emoji: "🟢",
    label: "Alive",
    hint: "Moving steadily",
  };
}

/** Like formatMinutes but renders 0 as "0m" instead of "N/A". */
export function formatBudgetMinutes(minutes: number | null | undefined): string {
  const value = minutes ?? 0;
  if (value <= 0) return "0m";
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Momentum as a single dot color (no text). 🟢 alive / 🟡 slowing / 🔴 stalled;
 * gray for done/paused projects (momentum === null).
 */
export function momentumDotColor(momentum: Momentum): string {
  if (!momentum) return "#9ca3af";
  switch (momentum.level) {
    case "alive":
      return "#22c55e";
    case "slowing":
      return "#eab308";
    case "stalled":
      return "#ef4444";
    default:
      return "#9ca3af";
  }
}

/** Compact relative day for cards: "Today", "3d", "2w", "5mo", "1y+", or "—". */
export function formatLastWorkedShort(value: Date | null | undefined, now: Date): string {
  if (!value) return "—";
  const startOfDay = (d: Date) => {
    const next = new Date(d);
    next.setHours(0, 0, 0, 0);
    return next;
  };
  const diffDays = Math.round(
    (startOfDay(now).getTime() - startOfDay(value).getTime()) / 86_400_000,
  );
  if (diffDays <= 0) return "Today";
  if (diffDays < 7) return `${diffDays}d`;
  if (diffDays < 30) return `${Math.round(diffDays / 7)}w`;
  if (diffDays < 365) return `${Math.round(diffDays / 30)}mo`;
  return "1y+";
}

/** "Today", "2 days ago", "3 weeks ago", or "Never". LA-pinned server clock. */
export function formatLastWorked(value: Date | null | undefined, now: Date): string {
  if (!value) return "Never";
  const startOfDay = (d: Date) => {
    const next = new Date(d);
    next.setHours(0, 0, 0, 0);
    return next;
  };
  const diffDays = Math.round(
    (startOfDay(now).getTime() - startOfDay(value).getTime()) / 86_400_000,
  );
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 14) return "Last week";
  const weeks = Math.round(diffDays / 7);
  if (weeks < 5) return `${weeks} weeks ago`;
  const months = Math.round(diffDays / 30);
  if (months < 2) return "A month ago";
  if (months < 12) return `${months} months ago`;
  return ">1 year ago";
}

// ---------------------------------------------------------------------------
// Project task tab: one list from two sources.
//
// A project's task tab used to read only the board's own ProjectTask rows, so
// a Do List task linked to the project (DoItem.projectId) never appeared
// there, and the project showed "0 open tasks" while the Do List showed
// several. These helpers fold linked Do List tasks into the same list.
// ---------------------------------------------------------------------------

export type ProjectTaskSource = "project" | "do";

export type ProjectTaskView = {
  id: string;
  title: string;
  done: boolean;
  isToday: boolean;
  sortOrder: number;
  createdAt: Date;
  /** "project" = a board task; "do" = a Do List task linked to the project. */
  source: ProjectTaskSource;
};

/** The few DoItem fields the project task tab needs. */
export type LinkedDoTaskRow = {
  id: string;
  title: string;
  status: string | null;
  lane: string | null;
  createdAt: Date;
};

export type ProjectTaskCounts = { open: number; done: number };

/** A Do List task as the project tab shows it: "today" lane = Today, else Backlog. */
export function doTaskToProjectTask(row: LinkedDoTaskRow, sortOrder: number): ProjectTaskView {
  return {
    id: row.id,
    title: row.title,
    done: row.status === "done",
    isToday: row.lane === "today",
    sortOrder,
    createdAt: row.createdAt,
    source: "do",
  };
}

/**
 * Board tasks plus linked Do List tasks, in the tab's order: open before done,
 * Today before Backlog, board tasks in their own order, then Do List tasks
 * oldest first.
 */
export function mergeProjectTasks(
  projectTasks: Omit<ProjectTaskView, "source">[],
  doTasks: LinkedDoTaskRow[],
): ProjectTaskView[] {
  const board: ProjectTaskView[] = projectTasks.map((task) => ({ ...task, source: "project" }));
  const maxSort = board.reduce((max, task) => Math.max(max, task.sortOrder), 0);
  const linked = [...doTasks]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((row, index) => doTaskToProjectTask(row, maxSort + 1 + index));
  return [...board, ...linked].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** Per-project open/done totals across both sources. */
export function mergeTaskCounts(
  board: Map<string, ProjectTaskCounts>,
  linked: Map<string, ProjectTaskCounts>,
): Map<string, ProjectTaskCounts> {
  const merged = new Map<string, ProjectTaskCounts>();
  for (const [projectId, counts] of board) merged.set(projectId, { ...counts });
  for (const [projectId, counts] of linked) {
    const current = merged.get(projectId) ?? { open: 0, done: 0 };
    merged.set(projectId, {
      open: current.open + counts.open,
      done: current.done + counts.done,
    });
  }
  return merged;
}

// ---------------------------------------------------------------------------
// A project's next step, from either list.
//
// A step you can tick, start or put on a day has to be a task, not a line of
// text: free text can't be finished, so old ones ("Weigh in tomorrow
// morning") sat on the board for months. So a stored step wins while it names
// an open task, then the first task you already lined up (Today, then Next),
// then the board's own list. Leftover text with no task behind it only shows
// when nothing is lined up, and turns into a task the moment it's used.
// ---------------------------------------------------------------------------

export type NextStep = {
  title: string;
  /** "do" = a Do List task, "project" = a board task, "text" = only words so far. */
  kind: "do" | "project" | "text";
  /** The task's id; null for "text". */
  id: string | null;
};

export type StepOption = { id: string; title: string };

const NEXT_STEP_LANE_RANK: Record<string, number> = { today: 0, next: 1, later: 2, someday: 3 };

const stepKey = (value: string) => value.trim().toLowerCase();

/** Open linked tasks in the order they would come up: ready first, then by lane, oldest first. */
function openStepOrder(linked: LinkedDoTaskRow[]): LinkedDoTaskRow[] {
  return linked
    .filter((task) => task.status !== "done")
    .sort((a, b) => {
      const waiting = Number(a.status === "waiting") - Number(b.status === "waiting");
      if (waiting !== 0) return waiting;
      const lane = (NEXT_STEP_LANE_RANK[a.lane ?? ""] ?? 9) - (NEXT_STEP_LANE_RANK[b.lane ?? ""] ?? 9);
      if (lane !== 0) return lane;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
}

export function resolveNextStep(
  stored: string | null | undefined,
  linked: LinkedDoTaskRow[],
  /** Open board tasks, in the board's order. */
  board: StepOption[] = [],
): NextStep | null {
  const open = openStepOrder(linked);
  const asDo = (task: LinkedDoTaskRow): NextStep => ({ title: task.title, kind: "do", id: task.id });
  const asBoard = (task: StepOption): NextStep => ({ title: task.title, kind: "project", id: task.id });

  const storedClean = stored?.trim() || null;
  if (storedClean) {
    const key = stepKey(storedClean);
    const named = open.find((task) => stepKey(task.title) === key && task.status !== "waiting");
    if (named) return asDo(named);
    const namedBoard = board.find((task) => stepKey(task.title) === key);
    if (namedBoard) return asBoard(namedBoard);
  }
  const linedUp = open.find(
    (task) => task.status !== "waiting" && (task.lane === "today" || task.lane === "next"),
  );
  if (linedUp) return asDo(linedUp);
  if (board[0]) return asBoard(board[0]);
  if (storedClean && !linked.some((task) => stepKey(task.title) === stepKey(storedClean))) {
    return { title: storedClean, kind: "text", id: null };
  }
  return open[0] ? asDo(open[0]) : null;
}

/** Just the words of the next step. */
export function pickNextStep(
  stored: string | null | undefined,
  linked: LinkedDoTaskRow[],
  board: StepOption[] = [],
): string | null {
  return resolveNextStep(stored, linked, board)?.title ?? null;
}

/** Up to `limit` other open tasks that could come next, for "What's next?". */
export function otherSteps(linked: LinkedDoTaskRow[], current: NextStep | null, limit = 4): StepOption[] {
  return openStepOrder(linked)
    .filter((task) => task.id !== current?.id && task.status !== "waiting")
    .slice(0, limit)
    .map((task) => ({ id: task.id, title: task.title }));
}

/**
 * Honest pace for a weekly time budget: minutes so far against what the
 * week should show by now (budget × share of the week gone, Monday start).
 * Null when there is no budget. "behind" below half the expected pace, but
 * never before the expected amount reaches an hour (Monday morning is fine).
 */
export function budgetPace(input: {
  weekMinutes: number;
  budgetMinutes: number | null;
  now: Date;
  /** Days off ("YYYY-MM-DD"): the week asks for that much less. */
  restDays?: ReadonlySet<string>;
}): { line: string; behind: boolean; expectedMinutes: number } | null {
  const { weekMinutes, now } = input;
  if (!input.budgetMinutes || input.budgetMinutes <= 0) return null;
  const day = (now.getDay() + 6) % 7; // Monday = 0
  const hourShare = (now.getHours() + now.getMinutes() / 60) / 24;
  let daysOn = 0;
  let daysGone = 0;
  for (let i = 0; i < 7; i++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day + i);
    if (input.restDays?.has(localDayKey(date))) continue;
    daysOn += 1;
    daysGone += i < day ? 1 : i === day ? hourShare : 0;
  }
  if (daysOn === 0) {
    const line = weekMinutes > 0 ? `${formatBudgetMinutes(weekMinutes)} this week, a week off` : "A week off";
    return { line, behind: false, expectedMinutes: 0 };
  }
  const budgetMinutes = Math.round((input.budgetMinutes * daysOn) / 7);
  const expected = Math.round(input.budgetMinutes * Math.min(1, daysGone / 7));
  const restingToday = input.restDays?.has(localDayKey(now)) ?? false;
  const behind = !restingToday && expected >= 60 && weekMinutes < expected * 0.5;
  const base = `${formatBudgetMinutes(weekMinutes)} of ${formatBudgetMinutes(budgetMinutes)} this week`;
  return {
    line: behind ? `Behind: ${base}, about ${formatBudgetMinutes(expected)} by now` : base,
    behind,
    expectedMinutes: expected,
  };
}
