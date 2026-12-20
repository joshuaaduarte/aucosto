import Link from "next/link";
import { auth } from "@/auth";
import { startOfMonth, startOfPreviousMonth } from "@/lib/money";
import { listCalendarItems, listUpcomingCalendarItems } from "@/lib/services/calendar";
import { restBlockCounts } from "@/lib/plan-load";
import { listDoItems } from "@/lib/services/do";
import { listAccounts, listTransactions } from "@/lib/services/finance";
import { listHabits, listSuggestedHabits } from "@/lib/services/habits";
import { getSeason, listBoardProjects, listProjects } from "@/lib/services/projects";
import { seasonStatus } from "@/lib/project-season";
import {
  getActiveRhythm,
  getTodayWakeStatus,
  listRecentRhythms,
} from "@/lib/services/rhythms";
import { listReflections, listRecentMoods } from "@/lib/services/reflect";
import { getWhoopMorningPrefill } from "@/lib/services/whoop";
import { getCurrentPlace } from "@/lib/services/location";
import { getLastActivityBefore, listPlannedBlocks } from "@/lib/services/day-plan";
import {
  PLAN_TODAY_CUTOFF_HOUR,
  deriveReturnState,
  startOfDay as startOfPlanDay,
} from "@/lib/day-plan";
import {
  buildDayFacts,
  deriveInsightOfTheDay,
} from "@/lib/insights";
import { getRunningEntry, listCompletedSince, listEntriesBetween } from "@/lib/services/time";
import { dayKey, isRatedReflection, reflectionStreak } from "@/lib/reflect";
import { startOfToday, startOfWeek } from "@/lib/time";
import { sumDurations } from "@/lib/time-summary";
import { getViewerContext } from "@/lib/viewer-context";
import { ConnectionsSection } from "./_components/connections-section";
import { GlanceRow } from "./_components/glance-row";
import { MiniMeCard } from "./_components/mini-me-card";
import { loadMiniMe } from "@/lib/mini-me-data";
import { loadHealthGlance } from "@/lib/health-history";
import { ForYouList, type ForYouItem } from "./_components/for-you-list";
import { tidyHeadline } from "@/lib/do-tidy";
import { DecisionPromptsSection } from "./_components/decision-prompts-section";
import { FocusModuleCard } from "./_components/focus-module-card";
import {
  deriveConnections,
  deriveFocusModule,
  deriveTopActions,
  hourOfDayGreeting,
  resolveViewerTimeZone,
  sumSpend,
} from "./_components/hub-derive";
import { HubHeader } from "./_components/hub-header";
import { RhythmHubCard } from "./_components/rhythm-hub-card";
import { SleepStatusCard } from "./_components/sleep-status-card";
import { ProjectsProgressSection } from "./_components/projects-progress-section";
import { QuickActionsSection } from "./_components/quick-actions-section";
import { InsightOfTheDayCard } from "./_components/insight-of-the-day";
import { ReflectSection } from "./_components/reflect-section";
import { HubMore } from "./_components/hub-more";
import { ReturnCard } from "./_components/return-card";
import { TodayPlanCard, type HubPlanBlock } from "./_components/today-plan-card";
import { toFitTasksView } from "./_components/fit-tasks-view";
import { listBlockWork } from "@/lib/services/time-calendar";
import { getTaskFitPlan } from "@/lib/services/task-fit";
import { listSuggestedTasksForNow, loadWorkTaskTest, okToSuggest } from "@/lib/services/work-hours";
import { getLiveDay } from "@/lib/services/live-day";
import { getActivityJoinSuggestions } from "@/lib/services/activity-names";
import { SameActivityCard } from "./_components/same-activity-card";
import { blockDisplayState, blockWorkLabel, type BlockWork } from "@/lib/block-work";
import { WorkspaceSection } from "./_components/workspace-section";
import { after } from "next/server";
import { syncStaleCalendarFeeds } from "@/lib/services/calendar-feeds";
import { ConfirmEventsCard } from "./_components/confirm-events-card";
import { EveningCheckIn } from "./_components/evening-check-in";
import { loadPhoneLock } from "./_components/phone-lock-data";
import { LockTaskPicker } from "./_components/lock-task-picker";
import { LOCK_UNLOCK_MINUTES, lockDayLine } from "@/lib/app-lock";
import { loadConfirmRows } from "./_components/confirm-events-data";
import { loadCloseoutOffers } from "@/lib/services/do/closeout";
import { loadTidyNotice, runDailyTaskSink } from "@/lib/services/do/tidy";
import { TidyTasksCard } from "./_components/tidy-tasks-card";
import { QuietDayCard } from "./_components/quiet-day-card";
import { getQuietDay } from "@/lib/services/quiet-day";
import { StaleDataCard } from "./_components/stale-data-card";
import { WeeklyReviewCard } from "./_components/weekly-review-card";
import { listSavedReviews, listShippedWeeks } from "@/lib/services/review";
import { hubReviewState, priorityOutcomes, shipOutcome } from "@/lib/weekly-review";
import { loadStaleNotices } from "./_components/stale-data-data";
import { AgentAddedCard } from "./_components/agent-added-card";
import { PhoneChangesCard } from "./_components/phone-changes-card";
import { PlaceSuggestionsNudge } from "./_components/place-suggestions-nudge";
import { loadDayAsks } from "./_components/day-asks-data";
import { DayTimeline } from "./day/_components/day-timeline";
import { StopsSwitch } from "./day/_components/stops-switch";
import { PhoneSetupCard } from "./_components/phone-setup-card";
import { headlineText } from "@/lib/phone-nudges";
import { loadPhoneToday } from "./_components/phone-today-data";
import { loadPhoneChangeRows } from "./_components/phone-changes-data";
import { loadAgentAddedRows } from "./_components/agent-added-data";
import { loadAppStreak } from "./_components/app-streak-data";
import { loadGame } from "@/lib/game-data";
import { GameLines } from "./_components/game-lines";
import { milestoneLine, sharedWeekLine, winsLine } from "@/lib/game";
import { PeopleCard, peopleReminderLine } from "./_components/people-card";
import { loadPeopleReminders } from "@/lib/services/rolodex-reminders";
import { loadPeopleCardExtras } from "@/lib/services/rolodex-autolink";
import { LowDayCard, LowDayOffer, LowDaySwitch } from "./_components/low-day-card";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
import { lowDayOffer, restPickForDay } from "@/lib/low-day";
import { streakDayKey } from "@/lib/app-streak";
import { DeadlinesList } from "./_components/deadlines-list";
import { ProjectNeedsList } from "./_components/project-needs-list";
import { listProjectNeeds } from "@/lib/services/project-tools";
import { needsHeadline } from "@/lib/project-tools";
import { deadlinesHeadline, deadlinesView } from "@/lib/deadlines";
import { deriveDailyDigest } from "./_lib/daily-digest";
import { deriveHubPrompts } from "./_lib/hub-prompts";
import { buildTodayTimeline, pickNowCards } from "./_lib/hub-now";

export default async function HubPage() {
  const session = await auth();
  const context = await getViewerContext();
  const firstName = session?.user?.name?.split(" ")[0];
  const timezone = resolveViewerTimeZone(context?.timezone);

  const userId = context?.effectiveUserId;
  const financeUserId = context?.financeUserId ?? userId;
  const financeVisible = context?.financeVisible ?? false;

  // Linked calendar feeds refresh after the response (never blocks the hub);
  // the calendar page awaits the same call, the cron covers quiet days.
  if (userId && context?.role !== "partner") {
    const feedUserId = userId;
    after(() => syncStaleCalendarFeeds(feedUserId));
  }

  const [
    runningEntry,
    weekEntries,
    accounts,
    thisMonthTx,
    lastMonthTx,
    suggestedTasks,
    suggestedHabits,
    allHabits,
    projects,
    upcomingCalendar,
    recentMoods,
    entries8w,
    recentReflections,
    allTasks,
  ] = userId
    ? await Promise.all([
        getRunningEntry(userId),
        listCompletedSince(userId, startOfWeek()),
        financeVisible
          ? listAccounts(financeUserId ?? userId)
          : Promise.resolve([]),
        financeVisible
          ? listTransactions(financeUserId ?? userId, { since: startOfMonth(), limit: 1000 })
          : Promise.resolve([]),
        financeVisible
          ? listTransactions(financeUserId ?? userId, {
              since: startOfPreviousMonth(),
              limit: 1000,
            })
          : Promise.resolve([]),
        // Outside working hours, no work tasks unless due today or overdue.
        listSuggestedTasksForNow(userId, { limit: 3 }),
        listSuggestedHabits(userId, { limit: 3 }),
        listHabits(userId),
        listProjects(userId),
        listUpcomingCalendarItems(userId, { limit: 3 }),
        listRecentMoods(userId, { days: 7 }),
        listEntriesBetween(userId, {
          from: (() => {
            const start = new Date();
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - 8 * 7);
            return start;
          })(),
          to: new Date(),
        }),
        listReflections(userId, {
          sinceKey: (() => {
            const start = new Date();
            start.setDate(start.getDate() - 60);
            return start.toLocaleDateString("en-CA");
          })(),
          limit: 70,
        }),
        listDoItems(userId, { includeDone: true }),
      ])
    : [null, [], [], [], [], [], [], [], [], [], [], [], [], []];

  // Rhythm inputs: today's morning check-in, any running sleep session, and
  // recent sessions (to find the current night's sleep). Fetched separately to
  // keep the big tuple above intact. The morning card still gates its window in
  // the BROWSER (see RhythmHubCard); the always-on sleep card derives its state
  // here from the LA-pinned server clock — single-user, owner in LA.
  const [wakeStatus, activeSleep, recentRhythms, currentPlace] = userId
    ? await Promise.all([
        getTodayWakeStatus(userId),
        getActiveRhythm(userId, "sleep"),
        listRecentRhythms(userId, { limit: 40 }),
        getCurrentPlace(userId),
      ])
    : [null, null, [], null];

  // Whoop's auto-detected wake data — fetched (external API) only while
  // today's wake is still uncaptured, i.e. exactly while the morning prompt
  // is showing. Degrades to null when not connected / not configured.
  const whoopPrefill =
    userId && wakeStatus && !wakeStatus.captured
      ? await getWhoopMorningPrefill(userId)
      : null;

  const now = new Date();
  // Projects in Now for the hub module (the board's view: next step, hours).
  const boardProjects = userId ? await listBoardProjects(userId) : [];
  const projectSeason = userId && context?.role !== "partner" ? await getSeason(userId) : null;
  const projectSeasonStatus = projectSeason ? seasonStatus(projectSeason, now) : null;
  const confirmRows =
    userId && context?.role !== "partner" ? await loadConfirmRows(userId, now) : [];
  // Stops the phone noticed that still need a yes (/app/day).
  const dayAsks =
    userId && context?.role !== "partner"
      ? await loadDayAsks({ userId, financeUserId: financeVisible ? (financeUserId ?? userId) : null }, now)
      : [];
  // The stale-task sink also runs from the morning cron, but that only covers
  // people with notifications on. Opening the hub runs it too, at most once a
  // day, and a failure here must never break the page.
  if (userId && context?.role !== "partner") {
    await runDailyTaskSink(userId, now).catch((error) => {
      console.error("[hub] daily task sink failed", error);
      return 0;
    });
  }
  const [taskCloseRows, tidyNotice] =
    userId && context?.role !== "partner"
      ? await Promise.all([loadCloseoutOffers(userId, now), loadTidyNotice(userId, now)])
      : [[], null];
  // Nothing logged and no plan by late morning: draft the day so far from the
  // usual day and the phone's drives and walks. Never throws.
  const quietDay = userId && context?.role !== "partner" ? await getQuietDay(userId, now) : null;
  const agentAddedRows =
    userId && context?.role !== "partner" ? await loadAgentAddedRows(userId, startOfToday()) : [];
  const phoneChangeRows =
    userId && context?.role !== "partner" ? await loadPhoneChangeRows(userId, startOfToday(), now) : [];
  // Phone app time today (Shortcuts app automations). Null unless set up and
  // something arrived today; never throws.
  const phoneToday =
    userId && context?.role !== "partner"
      ? await loadPhoneToday(userId, entries8w, startOfToday(), now)
      : null;
  // The app lock: today's picked tasks and, in the evening, tomorrow's pick.
  // Null unless the phone sends app signals and a lock is on; never throws.
  const phoneLock = userId && context?.role !== "partner" ? await loadPhoneLock(userId, now) : null;
  // Last night's sleep and steps so far, for the glance row's Health tile.
  // Null until the phone has sent something; never throws.
  const healthGlance =
    userId && context?.role !== "partner" ? await loadHealthGlance(userId, now) : null;
  // Low-day mode: today's state, the rest menu, and whether today is a rest
  // day (no low-day offer then). Owner only; never throws.
  const todayKey = streakDayKey(now);
  const [lowDay, restDaysToday] =
    userId && context?.role !== "partner"
      ? await Promise.all([
          getLowDay(userId, todayKey, now),
          listRestDays(userId, startOfToday()).catch(() => new Set<string>()),
        ])
      : [null, new Set<string>()];
  const staleNotices =
    userId && context?.role !== "partner"
      ? await loadStaleNotices({
          userId,
          financeUserId: financeUserId ?? userId,
          financeVisible,
          accountCount: accounts.length,
          healthLinkedHabitCount: allHabits.filter((habit) => habit.healthMetric).length,
          now,
        })
      : [];
  // Mini Josh: how the day is going, as a little character (owner only).
  const miniMe =
    userId && context?.role !== "partner"
      ? await loadMiniMe({ userId, financeUserId: financeUserId ?? userId, financeVisible }, now)
      : null;
  const [savedReviews, shippedWeeks] =
    userId && context?.role !== "partner"
      ? await Promise.all([
          listSavedReviews(userId, new Date(now.getTime() - 21 * 86_400_000)),
          listShippedWeeks(userId, new Date(now.getTime() - 21 * 86_400_000)),
        ])
      : [[], new Set<string>()];
  const [appStreak, game] =
    context && context.role !== "partner"
      ? await Promise.all([loadAppStreak(context, now), loadGame(context, now)])
      : [null, null];
  // Birthdays this week, follow-ups due, people it's been too long with.
  // Owner only: the Rolodex isn't part of a partner's app.
  const [peopleReminders, peopleExtras] =
    userId && context?.role !== "partner"
      ? await Promise.all([loadPeopleReminders(userId, now), loadPeopleCardExtras(userId, now)])
      : [[], { topMention: null, todayNames: [] }];
  const reviewState = userId && context?.role !== "partner" ? hubReviewState(now, savedReviews) : null;
  const reviewOutcomes =
    reviewState?.kind === "priorities" ? priorityOutcomes(reviewState.review, allTasks) : [];
  const reviewShip = reviewState?.kind === "priorities" ? shipOutcome(reviewState.review, shippedWeeks) : null;
  const todayStart = startOfToday();

  // Sleep is always surfaced (like the running-timer bar) — never gated behind
  // a time-of-day window. We track the current night's "sleep cycle": the
  // boundary sits at 18:00 local (server is pinned to LA), so from 6pm on the
  // active cycle is tonight, and before 6pm it's last night. A sleep session
  // started within the cycle is the one the card reflects.
  const nowHour = now.getHours();
  const sleepCycleStart = new Date(now);
  if (nowHour < 18) {
    sleepCycleStart.setDate(sleepCycleStart.getDate() - 1);
  }
  sleepCycleStart.setHours(18, 0, 0, 0);

  const cycleSleep =
    (activeSleep && activeSleep.startedAt >= sleepCycleStart
      ? activeSleep
      : null) ??
    recentRhythms.find(
      (session) =>
        session.type === "sleep" && session.startedAt >= sleepCycleStart,
    ) ??
    null;
  const sleepCardState: "running" | "logged" | "none" = cycleSleep
    ? cycleSleep.endedAt === null
      ? "running"
      : "logged"
    : "none";
  // No session yet: before 6pm the natural prompt is "log last night"; from
  // 6pm on it's "going to bed".
  const sleepCardMode: "bedtime" | "backfill" =
    nowHour >= 18 ? "bedtime" : "backfill";
  // The sleep card is currently rendering the backfill form (no session for the
  // cycle, before the evening bedtime window). It already prompts for a wake
  // time, so the morning check-in card must not show its own "what time did you
  // wake up?" prompt at the same time (they were duplicative at dawn).
  const sleepBackfillShowing =
    sleepCardState === "none" && sleepCardMode === "backfill";
  const monthStart = startOfMonth();
  const previousMonthStart = startOfPreviousMonth();
  const weekTotalMs = sumDurations(weekEntries);
  const thisMonthSpentCents = sumSpend(
    thisMonthTx.filter((t) => t.date >= monthStart),
  );
  const lastMonthSpentCents = sumSpend(
    lastMonthTx.filter(
      (t) => t.date >= previousMonthStart && t.date < monthStart,
    ),
  );

  const digest = deriveDailyDigest({
    now,
    completedTodayEntries: weekEntries.filter(
      (entry) => entry.startedAt >= todayStart,
    ),
    runningEntry: runningEntry ? { startedAt: runningEntry.startedAt } : null,
    habits: allHabits,
    finance:
      financeVisible
        ? { monthTransactions: thisMonthTx.filter((t) => t.date >= monthStart) }
        : null,
  });

  const prompts = deriveHubPrompts({
    runningEntry,
    weekTotalMs,
    accounts: financeVisible ? accounts : undefined,
    thisMonthSpentCents:
      financeVisible ? thisMonthSpentCents : undefined,
    lastMonthSpentCents:
      financeVisible ? lastMonthSpentCents : undefined,
  });

  const topActions = deriveTopActions({
    runningEntry,
    suggestedTasks,
    suggestedHabits,
    upcomingCalendar,
    financeVisible,
    accounts,
  });
  const focus = deriveFocusModule({
    runningEntry,
    suggestedTasks,
    suggestedHabits,
    projects,
    upcomingCalendar,
    topActions,
  });
  const connections = deriveConnections({
    runningEntry,
    suggestedTasks,
    suggestedHabits,
    projects,
    upcomingCalendar,
  });

  const todayLong = new Intl.DateTimeFormat([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: timezone,
  }).format(now);

  const greeting = hourOfDayGreeting(timezone);

  // Reflection strip: last 7 day keys (oldest → today), mood lookup, and
  // the evening-nudge state.
  const reflectDays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(todayStart);
    day.setDate(day.getDate() - (6 - index));
    return dayKey(day);
  });
  const moodsByDay = Object.fromEntries(
    recentMoods.map((row) => [row.dateKey, row.mood]),
  );
  const reflectedToday = moodsByDay[dayKey(now)] != null;
  const isEvening = now.getHours() >= 18;
  // Consecutive-day reflection streak from the 60-day window already fetched
  // for insights — pure derive, no extra query.
  const reflectStreak = reflectionStreak(
    recentReflections
      .filter((reflection) => isRatedReflection(reflection))
      .map((reflection) => reflection.dateKey),
    dayKey(now),
  );

  // Yesterday's reflection nags persistently until it's done — a passed day
  // left unreflected is a gap to close, and the morning (before noon) is the
  // natural time to do it, so it's loudest then.
  const yesterday = new Date(todayStart);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = dayKey(yesterday);
  const reflectedYesterday = moodsByDay[yesterdayKey] != null;
  const yesterdayLabel = yesterday.toLocaleDateString([], { weekday: "long" });
  const beforeNoon = now.getHours() < 12;

  // Insight of the day: rotates through whichever findings have enough data.
  const sixtyDaysAgo = new Date(todayStart);
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 59);
  const insightOfTheDay = deriveInsightOfTheDay({
    now,
    entries8w,
    tasks: allTasks.map((task) => ({
      completedAt: task.completedAt,
      estimatedMinutes: task.estimatedMinutes,
      actualMinutes: task.effectiveActualMinutes,
      bucket: task.bucket,
    })),
    days: buildDayFacts({
      entries: entries8w,
      reflections: recentReflections,
      from: sixtyDaysAgo,
      to: now,
      now,
    }),
  });

  // Re-entry after a gap. Both reads are cosmetic — a failure here must never
  // take down the hub, so each falls back to the "not returning" shape.
  const [lastActivityAt, todayPlan, todayEvents] = userId
    ? await Promise.all([
        getLastActivityBefore(userId, startOfPlanDay(now)).catch(() => null),
        listPlannedBlocks(userId, startOfPlanDay(now)).catch(() => []),
        listCalendarItems(userId, { from: startOfPlanDay(now), to: startOfPlanDay(now, 1) }).catch(() => []),
      ])
    : [null, [], []];
  // Blocks close themselves: finished time linked to a block counts it done
  // (derived here, never written). Cosmetic: an empty map on failure.
  const formatHubTime = (date: Date) =>
    date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone });
  const ownerView = Boolean(userId) && context?.role !== "partner";
  const [blockWork, fitPlan, liveDay, sameNameOffers, projectNeeds] = userId
    ? await Promise.all([
        listBlockWork(userId, todayEvents).catch(() => new Map<string, BlockWork>()),
        getTaskFitPlan(userId, now, now),
        // The live forecast (cosmetic: an empty day on failure).
        ownerView ? getLiveDay(userId, now, { formatTime: formatHubTime }) : Promise.resolve(null),
        // "Same as Commute?" is an evening question, one at a time.
        ownerView && now.getHours() >= 17
          ? getActivityJoinSuggestions(userId, now, 1)
          : Promise.resolve([]),
        // What waits on you in linked project tools (cosmetic: [] on failure).
        ownerView ? listProjectNeeds(userId, now) : Promise.resolve([]),
      ])
    : [new Map<string, BlockWork>(), null, null, [], []];
  const liveRows = new Map(
    (liveDay?.day.rows ?? []).map((row) => {
      const source = todayEvents.find((item) => item.id === row.id)?.sourceTool;
      return [
        row.id,
        {
          state: row.state,
          forecastStart: row.forecastStart,
          forecastEnd: row.forecastEnd,
          change: row.change,
          fixed: row.fixed,
          canToggleFixed: source !== "feed" && source !== "phone",
        },
      ] as const;
    }),
  );
  const hubWork = new Map(
    todayEvents.map((item) => {
      const work = blockWork.get(item.id);
      const state = blockDisplayState(item.status, work);
      return [
        item.id,
        {
          done: state === "done" || state === "worked" || restBlockCounts(item, now),
          inProgress: state === "in_progress",
          label: blockWorkLabel(item, work) ?? (restBlockCounts(item, now) ? "Rest counts" : null),
          firstStartedAt: work?.firstStartedAt ?? null,
        },
      ] as const;
    }),
  );
  const hubPlanBlocks: HubPlanBlock[] = buildTodayTimeline({
    planBlocks: todayPlan,
    events: todayEvents,
    work: hubWork,
    live: liveRows,
    now,
    formatTime: formatHubTime,
  });
  const canPlanToday = now.getHours() < PLAN_TODAY_CUTOFF_HOUR;

  const returnState = deriveReturnState({
    lastActiveAt: lastActivityAt,
    now,
    defaultWindowStart: todayStart,
  });

  // One "Now" slot instead of a stack of contextual cards (see _lib/hub-now).
  const nowCards = pickNowCards({
    hour: nowHour,
    sleepState: sleepCardState,
    morningCompleted: wakeStatus?.morning?.completed ?? false,
    reflectedToday,
  });

  const sleepCard = (
    <SleepStatusCard
      key="sleep"
      state={sleepCardState}
      mode={sleepCardMode}
      startedAtMs={cycleSleep?.startedAt.getTime() ?? null}
      endedAtMs={cycleSleep?.endedAt?.getTime() ?? null}
      sleepMinutes={cycleSleep?.durationMinutes ?? null}
      sessionId={cycleSleep?.id ?? null}
    />
  );
  const morningCard = (
    <RhythmHubCard
      key="morning"
      morning={
        // Skip the "what time did you wake up?" prompt whenever a wake
        // time is already known — from a morning check-in OR a sleep
        // session that ended today. A real check-in carries its own
        // completed state; a sleep-derived wake shows the in-progress
        // flow (habits + "Done with morning") instead of re-prompting.
        wakeStatus?.morning
          ? {
              started: true,
              completed: wakeStatus.morning.completed,
              wakeTime: wakeStatus.wakeTime,
              sleepMinutes: wakeStatus.sleepMinutes,
              // A real check-in has an editable wakeup session.
              wakeSessionId: wakeStatus.morning.id,
            }
          : wakeStatus?.captured
            ? {
                started: true,
                completed: false,
                wakeTime: wakeStatus.wakeTime,
                sleepMinutes: wakeStatus.sleepMinutes,
                // Sleep-derived wake — no wakeup row to edit.
                wakeSessionId: null,
              }
            : null
      }
      morningHabits={allHabits
        .filter((habit) => habit.dayPart === "morning")
        .map((habit) => ({
          id: habit.id,
          title: habit.title,
          completedToday: habit.completedToday,
        }))}
      sleepBackfillShowing={sleepBackfillShowing}
      whoop={whoopPrefill}
    />
  );
  const reflectToday = isEvening && !reflectedToday && userId ? (
    <EveningCheckIn
      key="reflect"
      phoneLine={phoneToday?.headline ? headlineText(phoneToday.headline) : null}
      lockLine={phoneLock ? lockDayLine(phoneLock.state) : null}
      habits={allHabits
        // Focus habits only when any are marked; never "later" ones.
        .filter((habit) =>
          allHabits.some((other) => other.focus === "focus")
            ? habit.focus === "focus"
            : habit.focus !== "later",
        )
        .filter(
          (habit) =>
            habit.dueToday &&
            (habit.cadence === "weekly" ? !habit.completedThisWeek : !habit.completedToday),
        )
        .slice(0, 8)
        .map((habit) => ({ id: habit.id, title: habit.title }))}
    />
  ) : (
    <ReflectSection
      key="reflect"
      days={reflectDays}
      moodsByDay={moodsByDay}
      reflectedToday={reflectedToday}
      isEvening={isEvening}
      streak={reflectStreak}
      isReturning={returnState.isReturning}
    />
  );
  // Logging last night is an ask, not something happening now: it joins the
  // "For you" list instead of leading the page.
  const sleepInForYou = Boolean(userId) && sleepBackfillShowing && nowCards.includes("sleep");
  const nowSlot = nowCards.map((card) =>
    card === "sleep" ? (
      sleepInForYou ? null : sleepCard
    ) : card === "morning" ? (
      morningCard
    ) : card === "reflect-today" ? (
      reflectToday
    ) : hubPlanBlocks.length > 0 || lowDay?.state.on ? null : (
      // With a plan, the plan card below already says what is next.
      <FocusModuleCard key="focus" focus={focus} />
    ),
  );

  // "For you": every small ask of the day as one row in one card.
  const peopleShown =
    peopleReminders.length > 0 || Boolean(peopleExtras.topMention) || peopleExtras.todayNames.length > 0;
  const firstPerson = peopleReminders[0] ? peopleReminderLine(peopleReminders[0]) : null;
  const confirmCount = confirmRows.length + taskCloseRows.length;
  const forYou: ForYouItem[] = [];
  // Low day: offered after a short night (rules in src/lib/low-day.ts).
  const lastNightMinutes =
    healthGlance?.sleepMinutes ??
    wakeStatus?.sleepMinutes ??
    (nowHour < 18 && cycleSleep?.endedAt ? cycleSleep.durationMinutes ?? null : null);
  const lowDayIsOn = lowDay?.state.on ?? false;
  // The low day's one must-do: first open Today task, but no work task out of
  // working hours unless it's due.
  const lowDayMustDo = lowDayIsOn && userId
    ? await loadWorkTaskTest(userId).then((isWork) => {
        const task = allTasks.find(
          (item) => item.status !== "done" && item.effectiveLane === "today" && okToSuggest(item, now, isWork),
        );
        return task ? { id: task.id, title: task.title } : null;
      })
    : null;
  const lowOffer = lowDay
    ? lowDayOffer({
        sleepMinutes: lastNightMinutes,
        state: lowDay.state,
        declinedToday: lowDay.declinedToday,
        resting: restDaysToday.has(todayKey),
      })
    : null;
  if (lowOffer) {
    forYou.push({
      key: "low-day",
      icon: "🌱",
      title: "Short night. Low day?",
      detail: lowOffer.line,
      needsAnswer: true,
      body: <LowDayOffer line={lowOffer.line} />,
    });
  }
  if (confirmCount > 0) {
    forYou.push({
      key: "confirm",
      icon: "✓",
      title: "Did these happen?",
      detail: `${confirmCount} to confirm from what you tracked`,
      needsAnswer: true,
      body: (
        <ConfirmEventsCard
          rows={confirmRows}
          taskRows={taskCloseRows.map((offer) => ({
            taskId: offer.taskId,
            taskTitle: offer.taskTitle,
            trackedLabel: offer.trackedLabel,
            minutes: offer.minutes,
          }))}
        />
      ),
    });
  }
  for (const ask of dayAsks) {
    forYou.push({
      key: `day-${ask.day}`,
      icon: "🗺️",
      title: ask.title,
      detail: ask.detail,
      needsAnswer: true,
      body: (
        <>
          <DayTimeline stops={ask.stops} day={ask.day} home={ask.home} onlyAsks />
          <Link href={`/app/day?date=${ask.day}`} className="mt-3 inline-block text-[0.8125rem] underline" style={{ color: "var(--text-muted)" }}>
            See the whole day on a map
          </Link>
        </>
      ),
    });
  }
  if (sleepInForYou) {
    forYou.push({
      key: "sleep",
      icon: "🌙",
      title: "Log last night's sleep",
      detail: "When you went to bed and woke up",
      needsAnswer: true,
      body: sleepCard,
    });
  }
  if (phoneLock?.pick) {
    const { day, dayKey: pickDay, options, pickedIds } = phoneLock.pick;
    const picked = options.filter((option) => pickedIds.includes(option.id));
    forYou.push({
      key: "lock-pick",
      icon: "🔒",
      title: picked.length > 0 ? `Picked for ${day}` : `Pick ${day}'s three`,
      detail:
        picked.length > 0
          ? picked.map((option) => option.title).join(", ")
          : `Closing them opens ${phoneLock.app} for ${LOCK_UNLOCK_MINUTES} minutes`,
      needsAnswer: picked.length === 0,
      body: <LockTaskPicker key={pickDay} dayKey={pickDay} options={options} pickedIds={pickedIds} />,
    });
  }
  if (phoneLock?.state.status === "tasks") {
    const open = phoneLock.state.tasks.filter((task) => !task.done);
    forYou.push({
      key: "lock-today",
      icon: "🔒",
      title: `${phoneLock.app} is locked: ${phoneLock.state.tasks.length - open.length} of ${phoneLock.state.needed} done`,
      detail: open.map((task) => task.title).join(", "),
      href: `/app/pause?app=${encodeURIComponent(phoneLock.app)}`,
    });
  }
  if (userId && !reflectedYesterday) {
    forYou.push({
      key: "reflect-yesterday",
      icon: "📝",
      title: `Reflect on ${yesterdayLabel}`,
      detail: beforeNoon ? "A minute before the day gets going" : "Yesterday is still open",
      href: `/app/reflect?date=${yesterdayKey}`,
    });
  }
  if (reviewState?.kind === "nudge") {
    forYou.push({
      key: "review",
      icon: "🗺️",
      title: "Weekly review",
      detail: `${reviewState.label} · five minutes, pick three`,
      href: "/app/review",
    });
  } else if (reviewState) {
    forYou.push({
      key: "review",
      icon: "🗺️",
      title: reviewState.heading,
      detail: [
        reviewOutcomes.length > 0
          ? `${reviewOutcomes.filter((outcome) => outcome.done).length} of ${reviewOutcomes.length} done`
          : null,
        reviewShip ? (reviewShip.shipped ? "shared ✓" : "share one thing") : null,
      ]
        .filter(Boolean)
        .join(" · "),
      needsAnswer: reviewShip ? !reviewShip.shipped : undefined,
      body: <WeeklyReviewCard state={reviewState} outcomes={reviewOutcomes} ship={reviewShip} />,
    });
  }
  // Project tools: reviews, Linear issues, failed deploys (src/lib/project-tools.ts).
  const needsTitle = needsHeadline(projectNeeds);
  if (needsTitle) {
    const lineCount = projectNeeds.reduce((sum, project) => sum + project.lines.length, 0);
    forYou.push({
      key: "project-tools",
      icon: "🧰",
      title: needsTitle,
      detail: `${lineCount === 1 ? "1 thing" : `${lineCount} things`} in your project tools`,
      needsAnswer: projectNeeds.some((project) => project.lines.some((line) => line.urgent)) || undefined,
      body: <ProjectNeedsList projects={projectNeeds} />,
    });
  }
  // Deadlines: each project's finish date counted down (src/lib/deadlines.ts).
  const deadlines = ownerView ? deadlinesView(boardProjects, now) : null;
  const deadlineTitle = deadlines ? deadlinesHeadline(deadlines) : null;
  if (deadlines && deadlineTitle) {
    const more = deadlines.rows.length + deadlines.undated.length - 1;
    forYou.push({
      key: "deadlines",
      icon: "⏳",
      title: deadlineTitle,
      detail: more > 0 ? `Deadlines · ${more} more` : "Deadlines",
      body: <DeadlinesList view={deadlines} />,
    });
  }
  if (projectSeasonStatus?.wrapDue) {
    forYou.push({
      key: "season",
      icon: "🏁",
      title: `Wrap up ${projectSeasonStatus.season.name}`,
      detail: `${projectSeasonStatus.timing} · pick the next three`,
      href: "/app/projects/season",
    });
  }
  if (peopleShown) {
    forYou.push({
      key: "people",
      icon: firstPerson?.emoji ?? "👋",
      title: firstPerson?.text ?? "People",
      detail:
        peopleReminders.length > 1
          ? `and ${peopleReminders.length - 1} more`
          : firstPerson?.detail ?? (peopleExtras.todayNames.length > 0 ? "Contact logged today" : null),
      body: <PeopleCard reminders={peopleReminders} extras={peopleExtras} />,
    });
  }
  if (phoneChangeRows.length > 0) {
    forYou.push({
      key: "phone-changes",
      icon: "📍",
      title: "Filled in for you",
      detail: `${phoneChangeRows.length} change${phoneChangeRows.length === 1 ? "" : "s"} today, Undo if wrong`,
      body: <PhoneChangesCard rows={phoneChangeRows} />,
    });
  }
  if (tidyNotice) {
    forYou.push({
      key: "tidy",
      icon: "🧹",
      title: tidyHeadline(tidyNotice.rows),
      detail: "Untouched for a while, moved down",
      body: <TidyTasksCard eventId={tidyNotice.eventId} rows={tidyNotice.rows} />,
    });
  }
  if (agentAddedRows.length > 0) {
    forYou.push({
      key: "agent-added",
      icon: "✨",
      title: "Added for you today",
      detail: `${agentAddedRows.length} ${agentAddedRows.length === 1 ? "thing" : "things"} Claude added · undo any`,
      body: <AgentAddedCard rows={agentAddedRows} startExpanded />,
    });
  }

  return (
    // Wide screens: the page breaks out of the reading column so the day
    // (left) and everything that wants a look (right) sit side by side.
    <div className="space-y-5 sm:space-y-6 xl:-mx-[110px]">
      <HubHeader
        todayLong={todayLong}
        greeting={greeting}
        firstName={firstName}
        placeLine={
          currentPlace
            ? `At ${currentPlace.place} since ${currentPlace.since.toLocaleTimeString(
                "en-US",
                { hour: "numeric", minute: "2-digit", timeZone: timezone },
              )}`
            : null
        }
      />

      {/* The day in a few numbers: time, habits, this week, phone, money. */}
      <GlanceRow
        lines={digest.lines}
        streak={appStreak}
        phone={phoneToday ? { headline: phoneToday.headline, summary: phoneToday.summary } : null}
        health={healthGlance}
        caption={
          game ? (
            <GameLines
              layout="inline"
              milestone={game.milestones ? milestoneLine(game.milestones) : null}
              wins={game.wins ? winsLine(game.wins) : null}
              challenge={game.challenge}
              shared={game.shared ? sharedWeekLine(game.shared) : null}
              habits={allHabits.map((habit) => ({ id: habit.id, title: habit.title }))}
              canChallenge
            />
          ) : null
        }
      />

      {miniMe ? <MiniMeCard view={miniMe} /> : null}

      {returnState.isReturning ? (
        <ReturnCard
          awayDays={returnState.awayDays}
          hasPlanToday={todayPlan.length > 0}
        />
      ) : null}

      <StaleDataCard notices={staleNotices} />

      <div className="space-y-5 sm:space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start xl:gap-8 xl:space-y-0">
      <div className="min-w-0 space-y-5 sm:space-y-6" data-testid="today-main">
      {lowDay && lowDayIsOn ? (
        <LowDayCard
          view={{
            done: [...lowDay.state.done],
            mustDo: lowDayMustDo,
            restMenu: lowDay.restMenu,
            restPick: restPickForDay(lowDay.restMenu, todayKey),
          }}
        />
      ) : null}

      {/* Now: only what fits this hour (focus, sleep, morning or reflection). */}
      {userId ? (
        nowSlot.some(Boolean) ? <div className="space-y-3">{nowSlot}</div> : null
      ) : (
        <FocusModuleCard focus={focus} />
      )}


      {quietDay ? <QuietDayCard key={`${quietDay.day}-${quietDay.state}`} view={quietDay} /> : null}

      {/* Today: what's now, large, then the rest of the plan as one timeline.
          On a low day the plan folds away: it's there, but not today's job. */}
      {userId && lowDayIsOn ? (
        <details className="rounded-lg border px-4 py-3" style={{ borderColor: "var(--border-faint)" }}>
          <summary className="cursor-pointer text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            The full plan (not today&apos;s job)
          </summary>
          <div className="mt-3">
            <TodayPlanCard
              blocks={hubPlanBlocks}
              runningLabel={runningEntry?.label ?? null}
              canPlanToday={canPlanToday}
              fit={null}
              live={null}
            />
          </div>
        </details>
      ) : null}
      {userId && !lowDayIsOn ? (
        <TodayPlanCard
          blocks={hubPlanBlocks}
          runningLabel={runningEntry?.label ?? null}
          canPlanToday={canPlanToday}
          fit={fitPlan ? toFitTasksView(fitPlan) : null}
          live={
            liveDay
              ? {
                  offer: liveDay.offer && liveDay.line ? liveDay.line : null,
                  lastShift: liveDay.lastShift
                    ? { batchId: liveDay.lastShift.batchId, moved: liveDay.lastShift.moved }
                    : null,
                }
              : null
          }
        />
      ) : null}
      {lowDay && !lowDayIsOn && !lowOffer ? <LowDaySwitch /> : null}
      {sameNameOffers.length > 0 ? <SameActivityCard suggestions={sameNameOffers} /> : null}

      </div>
      <div className="min-w-0 space-y-5 sm:space-y-6" data-testid="today-side">
      <ForYouList
        items={forYou}
        footer={<InsightOfTheDayCard insight={insightOfTheDay} variant="footer" />}
      />

      {userId && context?.role !== "partner" ? (
        <>
          <PhoneSetupCard />
          <StopsSwitch mode="offer" />
          <PlaceSuggestionsNudge />
        </>
      ) : null}
      </div>
      </div>

      <HubMore>
        {nowCards.includes("reflect-today") ? null : reflectToday}

        {userId && !nowCards.includes("sleep") && sleepCardState !== "none" ? sleepCard : null}

        <ProjectsProgressSection projects={boardProjects} nowMs={now.getTime()} />

        <QuickActionsSection
          runningEntry={runningEntry}
          weekTotalMs={weekTotalMs}
          financeVisible={financeVisible}
          thisMonthSpentCents={thisMonthSpentCents}
          lastMonthSpentCents={lastMonthSpentCents}
          upcomingCalendar={upcomingCalendar}
          suggestedTasks={suggestedTasks}
          suggestedHabits={suggestedHabits}
        />

        <DecisionPromptsSection prompts={prompts} />

        <ConnectionsSection connections={connections} />

        <WorkspaceSection financeVisible={financeVisible} />
      </HubMore>
    </div>
  );
}
