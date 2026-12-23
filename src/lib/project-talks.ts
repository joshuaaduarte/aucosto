// Outside conversations per project: customers, investors, anyone who isn't
// on the team. A project can want a few a week, counted next to its hours,
// because hours alone reward building and never ask who has seen it.
//
// Event log only: "project.talk_goal_set" (newest per project wins, 0 = off),
// "project.talk_logged" and "project.talk_removed" (meta.talkId).
// Pure; tested in tests/project-talks.test.ts.

import { mondayOf } from "./weekly-review";

export const TALK_GOAL_EVENT = "project.talk_goal_set";
export const TALK_LOGGED_EVENT = "project.talk_logged";
export const TALK_REMOVED_EVENT = "project.talk_removed";
export const TALK_EVENTS = [TALK_GOAL_EVENT, TALK_LOGGED_EVENT, TALK_REMOVED_EVENT];

export const TALK_GOAL_MAX = 10;
const RECENT = 5;

export type Talk = { id: string; who: string; learned: string | null; at: Date };

export type ProjectTalks = {
  /** Wanted per week; 0 = not tracked. */
  goal: number;
  thisWeek: number;
  lastWeek: number;
  /** Newest first. */
  recent: Talk[];
};

type TalkEvent = { type: string; refId: string | null; meta: unknown; at: Date };

/** Talks per project id. Events in any order. */
export function talksFromEvents(events: TalkEvent[], now: Date): Map<string, ProjectTalks> {
  const goals = new Map<string, number>();
  const talks = new Map<string, Talk[]>();
  const removed = new Set<string>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = (event.meta ?? {}) as Record<string, unknown>;
    if (event.type === TALK_GOAL_EVENT && typeof meta.perWeek === "number") {
      goals.set(event.refId, Math.min(TALK_GOAL_MAX, Math.max(0, Math.round(meta.perWeek))));
    } else if (event.type === TALK_LOGGED_EVENT && typeof meta.talkId === "string" && typeof meta.who === "string") {
      const list = talks.get(event.refId) ?? [];
      list.push({
        id: meta.talkId,
        who: meta.who,
        learned: typeof meta.learned === "string" && meta.learned ? meta.learned : null,
        at: event.at,
      });
      talks.set(event.refId, list);
    } else if (event.type === TALK_REMOVED_EVENT && typeof meta.talkId === "string") {
      removed.add(meta.talkId);
    }
  }
  const week = mondayOf(now);
  const before = new Date(week);
  before.setDate(before.getDate() - 7);
  const result = new Map<string, ProjectTalks>();
  for (const id of new Set([...goals.keys(), ...talks.keys()])) {
    const kept = (talks.get(id) ?? []).filter((talk) => !removed.has(talk.id)).reverse();
    result.set(id, {
      goal: goals.get(id) ?? 0,
      thisWeek: kept.filter((talk) => talk.at >= week).length,
      lastWeek: kept.filter((talk) => talk.at >= before && talk.at < week).length,
      recent: kept.slice(0, RECENT),
    });
  }
  return result;
}

/** "1 of 3 this week". */
export function talkCount({ thisWeek, goal }: Pick<ProjectTalks, "thisWeek" | "goal">): string {
  return `${thisWeek} of ${goal} this week`;
}

/** Today asks from Wednesday on, while there's still week left to fix it. */
export function talksToAsk<T extends { id: string }>(
  projects: T[],
  talks: Map<string, ProjectTalks>,
  now: Date,
): { project: T; talks: ProjectTalks } | null {
  const weekday = now.getDay();
  if (weekday === 1 || weekday === 2) return null;
  for (const project of projects) {
    const entry = talks.get(project.id);
    if (entry && entry.goal > 0 && entry.thisWeek < entry.goal) return { project, talks: entry };
  }
  return null;
}
