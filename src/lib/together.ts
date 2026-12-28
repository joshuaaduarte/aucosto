// Something new together: a shared list of things you and your partner
// haven't done yet, and one of them suggested for the next date. Both people
// add to it and tick what they did (household scope, event log only).
//
// Events: "home.together_added" (refId = idea id), "home.together_removed",
// "home.together_done". Pure; tested in tests/together.test.ts.

export const TOGETHER_ADDED_EVENT = "home.together_added";
export const TOGETHER_REMOVED_EVENT = "home.together_removed";
export const TOGETHER_DONE_EVENT = "home.together_done";
export const TOGETHER_EVENTS = [TOGETHER_ADDED_EVENT, TOGETHER_REMOVED_EVENT, TOGETHER_DONE_EVENT];
export const TOGETHER_MAX = 100;

/** Offered after your own ideas run out. */
export const TOGETHER_STARTERS = [
  "Take a dance class",
  "Cook a dish neither of you has made",
  "Walk a neighborhood you've never been to",
  "Try indoor climbing",
  "See live music by someone you don't know",
  "Take a pottery class",
  "Watch the sunrise somewhere new",
  "Play mini golf, loser picks dinner",
] as const;

export type TogetherIdea = { id: string; text: string; doneAt: Date | null };

/** In the order they were added. */
export function togetherFromEvents(
  events: ReadonlyArray<{ type: string; refId: string | null; meta: unknown; at: Date }>,
): TogetherIdea[] {
  const ideas = new Map<string, TogetherIdea>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    const meta = (event.meta && typeof event.meta === "object" ? event.meta : {}) as Record<string, unknown>;
    if (event.type === TOGETHER_ADDED_EVENT) {
      const text = typeof meta.text === "string" ? meta.text.trim().slice(0, TOGETHER_MAX) : "";
      if (text) ideas.set(event.refId, { id: event.refId, text, doneAt: null });
    } else if (event.type === TOGETHER_REMOVED_EVENT) {
      ideas.delete(event.refId);
    } else {
      const idea = ideas.get(event.refId);
      if (idea) idea.doneAt = meta.done === false ? null : event.at;
    }
  }
  return [...ideas.values()];
}

export type TogetherView = {
  /** Your own ideas not done yet, then the starters (no id). */
  open: Array<{ id: string | null; text: string }>;
  done: Array<{ id: string; text: string }>;
};

/** The first open idea is the suggestion: the one that has waited longest. */
export function togetherView(ideas: readonly TogetherIdea[]): TogetherView {
  const own = ideas.filter((idea) => idea.doneAt === null).map(({ id, text }) => ({ id, text }));
  const done = ideas
    .filter((idea) => idea.doneAt !== null)
    .sort((a, b) => b.doneAt!.getTime() - a.doneAt!.getTime())
    .map(({ id, text }) => ({ id, text }));
  const seen = new Set(ideas.map((idea) => idea.text.toLowerCase()));
  return {
    open: [...own, ...TOGETHER_STARTERS.filter((text) => !seen.has(text.toLowerCase())).map((text) => ({ id: null, text }))],
    done,
  };
}
