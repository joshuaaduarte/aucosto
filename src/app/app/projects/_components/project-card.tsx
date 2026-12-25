import type { BoardStatus, Momentum } from "@/lib/projects";

export type ProjectCardView = {
  id: string;
  name: string;
  /** Band + accent color: the area color, or a cycled default. */
  stripColor: string;
  momentum: Momentum;
  /** Now projects: "No time in 12 days · 0m of 7h this week · 18 days left". */
  statusLine: string;
  weekMinutes: number;
  weekMinutesLabel: string;
  lastWorkedShort: string;
  /** Epoch ms of the most recent time entry (0 if never) — sort key for the focus card. */
  lastWorkedMs: number;
  nextAction: string | null;
  openTaskCount: number;
  status: BoardStatus;
  statusLabel: string;
  /** Paused / done → rendered at 60% opacity. */
  dimmed: boolean;
  // Carried so the quick-action sheet + edit sheet can act without a refetch.
  intent: string | null;
  areaId: string | null;
  area: { id: string; name: string; color: string } | null;
  energyType: string;
  timeBudgetHours: string;
  targetDateValue: string;
  /** Work workspace name when linked into the Work Hub (e.g. "Lucid"). */
  workLabel: string | null;
  /** Parked projects: "Look again Feb 22" (from targetDate), else null. */
  lookAgain: string | null;
  /** The look-again date is today or past. */
  lookAgainDue: boolean;
};
