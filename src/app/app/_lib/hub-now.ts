// The hub's "Now" slot: instead of stacking every contextual card (focus,
// sleep, morning check-in, reflection) the hub shows only what fits the hour.
//
//   • asleep (a sleep session is running) → the sleep card, to wake up
//   • morning, until the morning check-in is done → sleep + morning
//   • evening → today's reflection, then "going to bed"
//   • otherwise → the one generated focus recommendation
//
// Which of those it is comes from dayMoment (today-moment.ts).
// Pure and server-side; the server clock is pinned to the owner's timezone.

import type { DayMoment } from "./today-moment";

export type NowCard = "sleep" | "morning" | "reflect-today" | "focus";

export function pickNowCards(input: {
  moment: DayMoment;
  sleepState: "running" | "logged" | "none";
  reflectedToday: boolean;
}): NowCard[] {
  const { moment, sleepState, reflectedToday } = input;
  if (sleepState === "running") return ["sleep"];
  if (moment === "morning") return ["sleep", "morning"];
  if (moment === "evening") {
    const cards: NowCard[] = [];
    if (!reflectedToday) cards.push("reflect-today");
    if (sleepState === "none") cards.push("sleep");
    return cards.length ? cards : ["focus"];
  }
  return ["focus"];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export type TimelineItem = {
  id: string;
  title: string;
  timeLabel: string;
  /** The item has ended. */
  past: boolean;
  /** "plan" blocks come from the plan page; "event" rows from the calendar. Both can start a timer. */
  kind: "plan" | "event";
  /** Marked done, or worked (finished time is linked to it). */
  done: boolean;
  /** A linked timer is running on it. */
  inProgress: boolean;
  /** "42m of 1h" when time is linked to it. */
  workLabel: string | null;
  /**
   * The planned start, shown small beside the time, when the day differs
   * from the plan: a done block that really started elsewhere, or a block
   * ahead whose forecast start has slipped.
   */
  plannedLabel: string | null;
  /** Never moved by "Shift the rest". */
  fixed: boolean;
  /** The person can flip fixed/flexible (not for linked-calendar events). */
  canToggleFixed: boolean;
  /** What the live forecast would do to it. */
  change: "none" | "shift" | "shorten" | "tomorrow";
  /** An earlier shift already gave it a copy tomorrow. */
  deferred: boolean;
  /** When what is running here started and is expected to end (ISO). */
  progress: { startIso: string; endIso: string; endLabel: string } | null;
};

/** Derived block state from linked time (see src/lib/block-work.ts). */
export type TimelineWork = {
  done: boolean;
  inProgress: boolean;
  label: string | null;
  /** First tracked start, to show when it really began. */
  firstStartedAt?: Date | null;
};

/** One block's row from the live forecast (see src/lib/live-day.ts). */
export type TimelineLive = {
  state: "done" | "in_progress" | "ahead" | "unknown" | "deferred";
  forecastStart: Date;
  forecastEnd: Date;
  change: "none" | "shift" | "shorten" | "tomorrow";
  fixed: boolean;
  canToggleFixed: boolean;
};

/** A real start this far from the plan is worth showing. */
const SHOW_PLANNED_AFTER_MS = 10 * 60_000;

type Timed = { id: string; title: string; startsAt: Date; endsAt: Date };

/**
 * Today's plan blocks and calendar events in one list, by start time. Events
 * that are themselves plan blocks (same id) are listed once, as plan blocks;
 * all-day events are left out (they have no place on a timeline).
 */
export function buildTodayTimeline(input: {
  planBlocks: Timed[];
  events: Array<Timed & { allDay?: boolean }>;
  now: Date;
  formatTime: (date: Date) => string;
  /** Per item id: done / in progress / "42m of 1h". Missing = open. */
  work?: Map<string, TimelineWork>;
  /** Per item id: the live forecast. Missing = the plan as written. */
  live?: Map<string, TimelineLive>;
}): TimelineItem[] {
  const planIds = new Set(input.planBlocks.map((b) => b.id));
  const rows = [
    ...input.planBlocks.map((b) => ({ ...b, kind: "plan" as const })),
    ...input.events.filter((e) => !e.allDay && !planIds.has(e.id)).map((e) => ({ ...e, kind: "event" as const })),
  ];
  return rows
    .map((row) => {
      const work = input.work?.get(row.id);
      const live = input.live?.get(row.id);
      const done = work?.done ?? false;
      const inProgress = (work?.inProgress ?? false) || live?.state === "in_progress";
      // What the day shows: the real start once it happened, the forecast
      // start while it is still ahead, otherwise the plan.
      let shown = row.startsAt;
      if ((done || inProgress) && work?.firstStartedAt) shown = work.firstStartedAt;
      else if (inProgress && live) shown = live.forecastStart;
      else if (live && (live.change === "shift" || live.change === "shorten")) shown = live.forecastStart;
      const differs = Math.abs(shown.getTime() - row.startsAt.getTime()) >= SHOW_PLANNED_AFTER_MS;
      // The list reads top to bottom in the order the day will really go:
      // a block the forecast moved sits at its new time, and one that would
      // move to tomorrow sits after everything still happening today.
      const sortAt = live?.change === "tomorrow" ? row.startsAt.getTime() + DAY_MS : shown.getTime();
      return {
        sortAt,
        plannedAt: row.startsAt.getTime(),
        id: row.id,
        title: row.title,
        timeLabel: input.formatTime(shown),
        past: row.endsAt < input.now && !(live && live.state === "ahead" && live.change !== "none"),
        kind: row.kind,
        done,
        inProgress,
        workLabel: work?.label ?? null,
        plannedLabel: differs ? input.formatTime(row.startsAt) : null,
        fixed: live?.fixed ?? false,
        canToggleFixed: live?.canToggleFixed ?? false,
        change: live?.change ?? "none",
        deferred: live?.state === "deferred",
        progress:
          inProgress && live && live.state === "in_progress"
            ? {
                startIso: live.forecastStart.toISOString(),
                endIso: live.forecastEnd.toISOString(),
                endLabel: input.formatTime(live.forecastEnd),
              }
            : null,
      };
    })
    .sort((a, b) => a.sortAt - b.sortAt || a.plannedAt - b.plannedAt)
    .map(({ sortAt: _sortAt, plannedAt: _plannedAt, ...item }) => item);
}
