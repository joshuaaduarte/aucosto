// One name per activity: joins between activity names ("Drive to Lucid" is
// the same as "Commute"), stored in the event log so nothing is renamed and
// a join can be taken back. Rules and matching live in
// src/lib/activity-names.ts. Composes the events and durations services.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  ACTIVITY_ALIAS_DECLINED_EVENT,
  ACTIVITY_ALIAS_EVENT,
  collapseDeclined,
  pairKey,
  suggestAliases,
  suggestKnownName,
  type AliasSuggestion,
  type KnownActivity,
} from "@/lib/activity-names";
import { durationKey } from "@/lib/learned-durations";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import {
  clearLearnedDurationsMemo,
  getLearnedDurations,
  listActivityAliases,
} from "@/lib/services/time-durations";

/** Activities with history, joined names already folded in. Empty on failure. */
export async function listKnownActivities(
  userId: string,
  now: Date = new Date(),
  options: { fresh?: boolean } = {},
): Promise<KnownActivity[]> {
  requireCan(userId, "time", "read");
  const stats = await getLearnedDurations(userId, now, options);
  return stats.map((stat) => ({
    key: stat.key,
    label: stat.label,
    sessions: stat.measured + stat.excluded,
    lastAt: stat.lastAt,
  }));
}

/** "Is X the same as Y?" offers, best first. Cosmetic: empty on failure. */
export async function getActivityJoinSuggestions(
  userId: string,
  now: Date = new Date(),
  limit = 3,
): Promise<AliasSuggestion[]> {
  requireCan(userId, "time", "read");
  try {
    const [known, declinedEvents] = await Promise.all([
      listKnownActivities(userId, now),
      listEventsOfTypeSince(userId, ACTIVITY_ALIAS_DECLINED_EVENT, new Date(0), { limit: 1000 }),
    ]);
    return suggestAliases(known, collapseDeclined(declinedEvents), limit);
  } catch (error) {
    console.error("[activity-names] suggestions failed", error);
    return [];
  }
}

/** The known name to offer for what was typed, or null. Cosmetic. */
export async function getKnownNameFor(
  userId: string,
  typed: string,
  now: Date = new Date(),
): Promise<{ label: string; key: string } | null> {
  requireCan(userId, "time", "read");
  try {
    const [known, aliases] = await Promise.all([
      listKnownActivities(userId, now),
      listActivityAliases(userId),
    ]);
    return suggestKnownName(typed, known, aliases);
  } catch (error) {
    console.error("[activity-names] name lookup failed", error);
    return null;
  }
}

export type JoinResult = {
  fromKey: string;
  intoKey: string;
  intoLabel: string;
  /** Sessions now counted under the kept name, and how many more it needs. */
  measured: number;
  needed: number;
};

/**
 * Join one activity name into another: both share one history from now on,
 * past sessions included. Names can be given as typed titles.
 */
export async function joinActivityNames(
  userId: string,
  input: { from: string; into: string },
): Promise<JoinResult> {
  requireCan(userId, "time", "write");
  const aliases = await listActivityAliases(userId);
  const fromKey = durationKey(input.from);
  const rawInto = durationKey(input.into);
  if (!fromKey || !rawInto) throw new Error("Both names are needed.");
  // Join into wherever the target already lives, so chains stay flat.
  const intoKey = aliases.get(rawInto) ?? rawInto;
  if (fromKey === intoKey) throw new Error("Those are already the same activity.");
  await recordEvent({
    userId,
    tool: "time",
    type: ACTIVITY_ALIAS_EVENT,
    refId: fromKey,
    meta: { from: fromKey, into: intoKey, fromLabel: input.from.trim(), intoLabel: input.into.trim() },
  });
  clearLearnedDurationsMemo(userId);
  const stats = await getLearnedDurations(userId, new Date(), { fresh: true });
  const stat = stats.find((row) => row.key === intoKey);
  return {
    fromKey,
    intoKey,
    intoLabel: stat?.label ?? input.into.trim(),
    measured: stat?.measured ?? 0,
    needed: stat?.needed ?? 0,
  };
}

/** Take a join back: the name gets its own history again. */
export async function unjoinActivityName(userId: string, from: string): Promise<void> {
  requireCan(userId, "time", "write");
  const fromKey = durationKey(from);
  if (!fromKey) throw new Error("A name is needed.");
  await recordEvent({
    userId,
    tool: "time",
    type: ACTIVITY_ALIAS_EVENT,
    refId: fromKey,
    meta: { from: fromKey, into: null },
  });
  clearLearnedDurationsMemo(userId);
}

/** "Not the same": this pair is never offered again. */
export async function declineActivityJoin(userId: string, a: string, b: string): Promise<void> {
  requireCan(userId, "time", "write");
  const keyA = durationKey(a);
  const keyB = durationKey(b);
  if (!keyA || !keyB || keyA === keyB) return;
  await recordEvent({
    userId,
    tool: "time",
    type: ACTIVITY_ALIAS_DECLINED_EVENT,
    refId: pairKey(keyA, keyB),
    meta: { a: keyA, b: keyB },
  });
}

/** Known activities + joins in a serializable shape for client forms. Cosmetic. */
export async function getKnownNamesForClient(
  userId: string,
  now: Date = new Date(),
): Promise<{
  names: Array<{ key: string; label: string; sessions: number; lastAt: string }>;
  aliases: Array<[string, string]>;
}> {
  requireCan(userId, "time", "read");
  try {
    const [known, aliases] = await Promise.all([
      listKnownActivities(userId, now),
      listActivityAliases(userId),
    ]);
    return {
      names: known
        .filter((row) => row.sessions >= 1)
        .slice(0, 150)
        .map((row) => ({ ...row, lastAt: row.lastAt.toISOString() })),
      aliases: [...aliases.entries()],
    };
  } catch (error) {
    console.error("[activity-names] client names failed", error);
    return { names: [], aliases: [] };
  }
}
