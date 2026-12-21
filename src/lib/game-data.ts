import "server-only";
import {
  PARTNER_STREAK_AREAS,
  showUpDayKeys,
  streakDayKey,
  streakWindowStart,
  STREAK_WINDOW_WEEKS,
} from "@/lib/app-streak";
import {
  accountedDayKeys,
  buildMilestones,
  buildSharedWeek,
  buildWinsWeek,
  challengeDaysSoFar,
  challengeProgress,
  currentChallenge,
  dayFromKey,
  showUpDaysFromRows,
  type Challenge,
  type ChallengeProgress,
  type Milestones,
  type SharedWeek,
  type WinsWeek,
} from "@/lib/game";
import { loadAccountedPct } from "@/lib/day-ledger-data";
import { listHouseholdMembers } from "@/lib/household";
import { weekStartOf } from "@/lib/insights/shared";
import { listEventDayRows, listUsageEvents } from "@/lib/services/events";
import { listHabitEntriesBetween } from "@/lib/services/habits";
import { listChallenges } from "@/lib/services/streaks";
import type { ViewerContext } from "@/lib/viewer-context";

// The game layer for the hub (and a partner's Home page): finished things
// vs your usual, the running 7-day challenge, all-time milestones and the
// household's shared week. Every piece is cosmetic, so each one degrades to
// null on its own instead of taking the page down.

export type GameView = {
  wins: WinsWeek | null;
  milestones: Milestones | null;
  challenge: ChallengeProgress | null;
  shared: SharedWeek | null;
};

type GameContext = Pick<
  ViewerContext,
  "effectiveUserId" | "householdUserId" | "householdId" | "isDemoMode" | "role"
>;

async function safe<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`game: ${label} failed`, error);
    return null;
  }
}

/** All-time show-up days for one person (own rows + shared household rows). */
export async function loadAllShowUpDays(
  personId: string,
  householdUserId: string | null,
  role: ViewerContext["role"],
): Promise<Set<string>> {
  const owners = householdUserId ? [personId, householdUserId] : [personId];
  const rows = await listEventDayRows(owners);
  return showUpDaysFromRows(rows, personId, role === "partner" ? PARTNER_STREAK_AREAS : null);
}

async function loadSharedWeek(
  context: GameContext,
  youDays: Set<string>,
  now: Date,
): Promise<SharedWeek | null> {
  if (!context.householdId || !context.householdUserId || context.isDemoMode) return null;
  const members = await listHouseholdMembers(context.householdId);
  const other = members.find(
    (member) => !member.removed && member.userId !== context.effectiveUserId,
  );
  if (!other) return null;
  const monday = weekStartOf(now);
  const events = await listUsageEvents([other.userId, context.householdUserId], monday, now, {
    leaveOutDevices: true,
  });
  const areas = other.role === "partner" ? PARTNER_STREAK_AREAS : null;
  return buildSharedWeek({
    youDays,
    partnerDays: showUpDayKeys(events, other.userId, areas),
    partnerName: other.name?.split(" ")[0] ?? other.email.split("@")[0]!,
    now,
  });
}

/** An "accounted" challenge's days, read from the day strip. */
export async function loadAccountedProgress(userId: string, challenge: Challenge, now: Date): Promise<ChallengeProgress> {
  const pct = await loadAccountedPct(userId, challengeDaysSoFar(challenge, now), now);
  return challengeProgress(challenge, accountedDayKeys(pct, now), now, pct.get(streakDayKey(now)) ?? null);
}

export async function loadGame(context: GameContext, now: Date): Promise<GameView> {
  const personId = context.effectiveUserId;
  const household =
    context.householdUserId && !context.isDemoMode ? context.householdUserId : null;
  const owners = household ? [personId, household] : [personId];
  const isPartner = context.role === "partner";
  const areas = isPartner ? PARTNER_STREAK_AREAS : null;

  const events =
    (await safe("events", () => listUsageEvents(owners, streakWindowStart(now), now, { leaveOutDevices: true }))) ?? [];
  const weekDays = showUpDayKeys(events, personId, areas);
  const todayKey = streakDayKey(now);

  const [allDays, challenges, shared] = await Promise.all([
    safe("all days", () => loadAllShowUpDays(personId, household, context.role)),
    isPartner ? Promise.resolve(null) : safe("challenges", () => listChallenges(personId, now)),
    safe("shared week", () => loadSharedWeek(context, weekDays, now)),
  ]);

  let challenge: ChallengeProgress | null = null;
  const running = challenges ? currentChallenge(challenges, now) : null;
  if (running?.kind === "accounted") {
    challenge = await safe("accounted days", () => loadAccountedProgress(personId, running, now));
  } else if (running) {
    let doneDays = weekDays;
    if (running.kind === "habit" && running.habitId) {
      const from = dayFromKey(running.startDay);
      from.setHours(0, 0, 0, 0);
      const to = dayFromKey(running.endDay);
      to.setDate(to.getDate() + 1);
      to.setHours(0, 0, 0, 0);
      const entries =
        (await safe("challenge entries", () =>
          listHabitEntriesBetween(personId, { from, to }),
        )) ?? [];
      doneDays = new Set(
        entries
          .filter((entry) => entry.habitId === running.habitId)
          .map((entry) => streakDayKey(entry.loggedAt)),
      );
    }
    challenge = challengeProgress(running, doneDays, now);
  }

  return {
    wins: isPartner
      ? null
      : buildWinsWeek({ events, personId, now, windowWeeks: STREAK_WINDOW_WEEKS }),
    milestones: allDays ? buildMilestones(allDays.size, allDays.has(todayKey)) : null,
    challenge,
    shared,
  };
}
