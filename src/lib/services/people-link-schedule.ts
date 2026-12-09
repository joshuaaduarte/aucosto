// The time, do, calendar and rolodex services call these after a write that
// can name someone: a time entry finished, a task completed, a block marked
// done, a person added or renamed. The work runs after the response
// (next/server `after`), so the originating write never waits on it or fails
// because of it, and anything saved right after (a note on a stopped timer,
// a calendar link on a confirmed block) is already in place.
//
// The orchestrator is loaded lazily: it pulls in several services, and the
// services import this module.

import "server-only";
import { after } from "next/server";

export type PeopleLinkSource = { kind: "time" | "task" | "block"; id: string };

const pendingMentionPass = new Set<string>();

function run(task: () => Promise<void>): void {
  if (process.env.VITEST) return;
  const guarded = async () => {
    await task().catch((error) => {
      console.error("[people-linking] failed", error);
    });
  };
  try {
    after(guarded);
  } catch {
    // Outside a request (scripts, crons that call services directly).
    void guarded();
  }
}

/** Link the people a finished source record names. Safe to call anywhere; never throws. */
export function schedulePeopleLink(userId: string, source: PeopleLinkSource): void {
  run(async () => {
    const { linkPeopleForSource } = await import("@/lib/people-linking");
    await linkPeopleForSource(userId, source);
  });
}

/** Match old unresolved @mentions to people (once per request). Never throws. */
export function scheduleMentionPass(userId: string): void {
  if (pendingMentionPass.has(userId)) return;
  pendingMentionPass.add(userId);
  run(async () => {
    pendingMentionPass.delete(userId);
    const { resolvePendingMentions } = await import("@/lib/people-linking");
    await resolvePendingMentions(userId);
  });
}
