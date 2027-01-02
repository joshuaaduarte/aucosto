import Link from "@/components/app-link";
import { startOfMonth, startOfPreviousMonth } from "@/lib/money";
import { listCalendarItems, listUpcomingCalendarItems } from "@/lib/services/calendar";
import { restBlockCounts } from "@/lib/plan-load";
import { listDoItems } from "@/lib/services/do";
import { listAccounts, listTransactions } from "@/lib/services/finance";
import { listHabits, listSuggestedHabits } from "@/lib/services/habits";
import { getSeason, listBoardProjects, listProjects } from "@/lib/services/projects";
import { seasonStatus } from "@/lib/project-season";
import { pickPush, pushHeadline } from "@/lib/project-steps";
import { loadNextSteps } from "@/lib/project-steps-data";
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
import { RestToday } from "./_components/streak-line";
import { GreenDayCard } from "./_components/green-day-card";
import { GlanceRow } from "./_components/glance-row";
import { MiniMeCard } from "./_components/mini-me-card";
import { quoteForLowDay, quoteWhenDrifting } from "@/lib/action-quotes";
import { bankMiniWeeks, loadMiniMe } from "@/lib/mini-me-data";
import { loadHealthGlance } from "@/lib/health-history";
import { ForYouList, type ForYouItem } from "./_components/for-you-list";
import { tidyHeadline } from "@/lib/do-tidy";
import { DecisionPromptsSection } from "./_components/decision-prompts-section";
import { FocusModuleCard } from "./_components/focus-module-card";
import {
  deriveConnections,
  deriveFocusModule,
  deriveTopActions,
  resolveViewerTimeZone,
  sumSpend,
} from "./_components/hub-derive";
import { HubHeader } from "./_components/hub-header";
import { RhythmHubCard } from "./_components/rhythm-hub-card";
import { SleepStatusCard } from "./_components/sleep-status-card";
import { ProjectPushRow, ProjectsProgressSection } from "./_components/projects-progress-section";
import { QuickActionsSection } from "./_components/quick-actions-section";
import { InsightOfTheDayCard } from "./_components/insight-of-the-day";
import { ReflectSection } from "./_components/reflect-section";
import { HubMore } from "./_components/hub-more";
import { ReturnCard } from "./_components/return-card";
import { TodayPlanCard, type HubPlanBlock } from "./_components/today-plan-card";
import { toFitTasksView } from "./_components/fit-tasks-view";
import { listBlockWork } from "@/lib/services/time-calendar";
import { getTaskFitPlan } from "@/lib/services/task-fit";
import { loadRightNow } from "@/lib/right-now";
import { RightNowList } from "./_components/right-now-list";
import { toRightNowRows } from "./_components/right-now-rows";
import { Card } from "@/components/ui";
import { loadWorkTaskTest, okToSuggest } from "@/lib/services/work-hours";
import { getLiveDay } from "@/lib/services/live-day";
import { getActivityJoinSuggestions } from "@/lib/services/activity-names";
import { SameActivityCard } from "./_components/same-activity-card";
import { blockDisplayState, blockWorkLabel, type BlockWork } from "@/lib/block-work";
import { WorkspaceSection } from "./_components/workspace-section";
import { after } from "next/server";
import { syncStaleCalendarFeeds } from "@/lib/services/calendar-feeds";
import { ConfirmEventsCard } from "./_components/confirm-events-card";
import { EveningCheckIn } from "./_components/evening-check-in";
import { YesterdayMood } from "./_components/yesterday-mood";
import { loadPhoneLock } from "./_components/phone-lock-data";
import { LockTaskPicker } from "./_components/lock-task-picker";
import { LOCK_UNLOCK_MINUTES, lockDayLine } from "@/lib/app-lock";
import { loadConfirmRows } from "./_components/confirm-events-data";
import { loadCloseoutOffers } from "@/lib/services/do/closeout";
import { loadTidyNotice, runDailyTaskSink } from "@/lib/services/do/tidy";
import { getJobSwitch } from "@/lib/services/job-switch";
import { loadJobLeftovers } from "@/lib/services/job-leftovers";
import { NEW_JOB_ROW_DAYS, daysIntoJob } from "@/lib/job-switch";
import { JobLeftoversCard } from "./_components/job-leftovers-card";
import { TidyTasksCard } from "./_components/tidy-tasks-card";
import { QuietDayCard } from "./_components/quiet-day-card";
import { getQuietDay } from "@/lib/services/quiet-day";
import { StaleDataCard } from "./_components/stale-data-card";
import { WeeklyReviewCard } from "./_components/weekly-review-card";
import { neediestGoal, weekStart } from "@/lib/life-budget";
import { formatMinutes as goalHours } from "@/lib/learned-durations";
import { loadBudgetWeek } from "@/lib/life-budget-data";
import { toBuiltDayView } from "@/lib/built-day-view";
import { loadAutoPlanned, loadDayOffer, runAutoPlan } from "@/lib/day-builder-data";
import { BuiltDayList } from "./plan/built-day";
import { AutoPlanned } from "./plan/auto-planned";
import { plansForToday, triggerNow, triggerWhen } from "@/lib/if-then";
import { getIfThenPlans } from "@/lib/services/goals";
import { IfThenRow } from "./_components/if-then-row";
import { listSavedReviews, listShippedWeeks } from "@/lib/services/review";
import { hubReviewState, priorityOutcomes, shipOutcome } from "@/lib/weekly-review";
import { loadStaleNotices } from "./_components/stale-data-data";
import { AgentAddedCard } from "./_components/agent-added-card";
import { PhoneChangesCard } from "./_components/phone-changes-card";
import { PlaceSuggestionsNudge } from "./_components/place-suggestions-nudge";
import { loadDayAsks } from "./_components/day-asks-data";
import { autoLogSureStops } from "@/lib/day-recap";
import { autoLogMacTime } from "@/lib/mac-memory-data";
import { loadSleepEstimate } from "@/lib/day-ledger-data";
import { believableNight } from "@/lib/device-activity";
import { DayTimeline } from "./day/_components/day-timeline";
import { StopsSwitch } from "./day/_components/stops-switch";
import { PhoneSetupCard } from "./_components/phone-setup-card";
import { headlineText } from "@/lib/phone-nudges";
import { loadPhoneToday } from "./_components/phone-today-data";
import { loadPhoneChangeRows } from "./_components/phone-changes-data";
import { loadAgentAddedRows } from "./_components/agent-added-data";
import { loadDayScore } from "@/lib/day-score-data";
import { TODAY_WEEKS } from "@/lib/day-score";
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
import { Why } from "@/components/ui/why";
import { streakDayKey } from "@/lib/app-streak";
import { DeadlinesList } from "./_components/deadlines-list";
import { ProjectNeedsList } from "./_components/project-needs-list";
import { listProjectNeeds } from "@/lib/services/project-tools";
import { needsHeadline } from "@/lib/project-tools";
import { moveNudge } from "@/lib/apartments";
import { loadApartments } from "@/lib/services/apartments";
import { deadlinesHeadline, deadlinesView } from "@/lib/deadlines";
import { homeZone, sameClock, zoneName } from "@/lib/server-zone";
import { listProjectTalks } from "@/lib/services/project-talks";
import { listTrials } from "@/lib/services/trials";
import { TRIAL_DAYS, openTrial, trialProgress, type Trial } from "@/lib/trials";
import { listDecideBy } from "@/lib/services/decide-by";
import { decideByDue, type DecideBy } from "@/lib/decide-by";
import { DecideByAsk } from "./projects/_components/decide-by";
import { listDecisions } from "@/lib/services/decisions";
import { decisionsDue, type Decision } from "@/lib/decisions";
import { CheckDecision } from "./reflect/decisions/decision-forms";
import { talkCount, talksToAsk, type ProjectTalks } from "@/lib/project-talks";
import { listTrips } from "@/lib/services/trips";
import { TRIP_SOON_DAYS, daysBetween, leadTrip, tripOn, tripRange, tripWhen } from "@/lib/trips";
import { deriveDailyDigest } from "./_lib/daily-digest";
import { deriveHubPrompts } from "./_lib/hub-prompts";
import { buildTodayTimeline, pickNowCards } from "./_lib/hub-now";
import { arrangeForYou, dayMoment } from "./_lib/today-moment";

export default async function HubPage() {
  const context = await getViewerContext();
  const timezone = resolveViewerTimeZone(context?.timezone);

  const userId = context?.effectiveUserId;
  const financeUserId = context?.financeUserId ?? userId;
  const financeVisible = context?.financeVisible ?? false;

  // Linked calendar feeds refresh after the response (never blocks the hub);
  // the calendar page does the same, the cron covers quiet days.
  if (userId && context?.role !== "partner") {
    const feedUserId = userId;
    after(() => syncStaleCalendarFeeds(feedUserId));
    // Mini Josh's finished weeks become saved totals.
    after(() => bankMiniWeeks(feedUserId).catch((error) => console.error("[mini-me] saving weeks failed", error)));
    // "Plan tomorrow by itself", for evenings when the push didn't run.
    after(() => runAutoPlan(feedUserId));
  }

  // Every read below is independent, so they all start at once: one round
  // of database trips instead of ~30 in a row (each trip is ~10-20 ms in
  // production, and the hub used to wait on them one after another). The few
  // reads that need another's answer chain off it inside the batch.
  const now = new Date();
  const owner = Boolean(userId) && context?.role !== "partner";
  const todayKey = streakDayKey(now);
  const reviewSince = new Date(now.getTime() - 21 * 86_400_000);
  const planDayStart = startOfPlanDay(now);
  const offerDay = now.getHours() >= PLAN_TODAY_CUTOFF_HOUR ? startOfPlanDay(now, 1) : now.getHours() < 11 ? planDayStart : null;
  const formatHubTime = (date: Date) =>
    date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone });
  // Signed in (any role) / owner-only reads; the fallback is what a viewer
  // without that read sees.
  const forViewer = <T,>(read: (id: string) => Promise<T>, fallback: T): Promise<T> =>
    userId ? read(userId) : Promise.resolve(fallback);
  const forOwner = <T,>(read: (id: string) => Promise<T>, fallback: T): Promise<T> =>
    userId && owner ? read(userId) : Promise.resolve(fallback);
  const financeId = financeUserId ?? userId;
  const forFinance = <T,>(read: (id: string) => Promise<T>, fallback: T): Promise<T> =>
    financeVisible && financeId ? read(financeId) : Promise.resolve(fallback);

  // The 8-week entries feed phone time; accounts and habits feed the "data
  // stopped arriving" card. Those chain off these promises.
  // Yesterday's stops nobody answered log themselves before the rows that
  // list them are read. One marker read when there is nothing to do.
  const stopsFilled = forOwner(
    (id) =>
      autoLogSureStops({ userId: id, financeUserId: financeVisible ? (financeUserId ?? id) : null }, now)
        // After the stops: a place you were at must not read as Mac time.
        .then(async (count) => count + (await autoLogMacTime(id, now))),
    0,
  );
  const accountsRead = forFinance((id) => listAccounts(id), []);
  // Every task, asked for first: the reads that only want open ones take them
  // from here (listDoItems).
  const allTasksRead = forViewer((id) => listDoItems(id, { includeDone: true }), []);
  const habitsRead = forViewer((id) => listHabits(id), []);
  const entries8wRead = forViewer(
    (id) =>
      listEntriesBetween(id, {
        from: (() => {
          const start = new Date();
          start.setHours(0, 0, 0, 0);
          start.setDate(start.getDate() - 8 * 7);
          return start;
        })(),
        to: new Date(),
      }),
    [],
  );
  // Rhythm inputs: today's morning check-in, any running sleep session, and
  // recent sessions (to find the current night's sleep). The morning card
  // still gates its window in the BROWSER (see RhythmHubCard); the always-on
  // sleep card derives its state here from the LA-pinned server clock.
  const wakeRead = forViewer((id) => getTodayWakeStatus(id), null);
  // The stale-task sink also runs from the morning cron, but that only covers
  // people with notifications on. Opening the hub runs it too, at most once a
  // day, and a failure here must never break the page. Reads that should see
  // the tidied list wait for it.
  const sinkDone = forOwner(
    (id) =>
      runDailyTaskSink(id, now).catch((error) => {
        console.error("[hub] daily task sink failed", error);
        return 0;
      }),
    0,
  );
  // Today's blocks; blocks close themselves (finished time linked to a block
  // counts it done; derived, never written). Cosmetic: empty on failure.
  const todayEventsRead = forViewer(
    (id) => listCalendarItems(id, { from: planDayStart, to: startOfPlanDay(now, 1) }).catch(() => []),
    [],
  );

  const [
    runningEntry,
    weekEntries,
    accounts,
    thisMonthTx,
    lastMonthTx,
    rightNow,
    suggestedHabits,
    allHabits,
    projects,
    upcomingCalendar,
    recentMoods,
    entries8w,
    recentReflections,
    allTasks,
    wakeStatus,
    activeSleep,
    recentRhythms,
    currentPlace,
    whoopPrefill,
    taskCloseRows,
    tidyNotice,
    jobSwitch,
    jobLeftovers,
    fitPlan,
    lastActivityAt,
    todayPlan,
    todayEvents,
    blockWork,
    liveDay,
    sameNameOffers,
    projectNeeds,
    boardProjects,
    projectSeason,
    confirmRows,
    dayAsks,
    quietDay,
    agentAddedRows,
    phoneChangeRows,
    phoneLock,
    healthGlance,
    deviceSleep,
    lowDay,
    restDaysToday,
    miniMe,
    savedReviews,
    shippedWeeks,
    goalBudget,
    appStreak,
    game,
    peopleReminders,
    peopleExtras,
    workTaskTest,
    phoneToday,
    staleNotices,
    moveRow,
    trips,
    projectTalks,
    projectSteps,
    ifThen,
    trials,
    decideBy,
    decisions,
    dayOffer,
    autoPlanned,
    dayScore,
  ] = await Promise.all([
    forViewer((id) => getRunningEntry(id), null),
    forViewer((id) => listCompletedSince(id, startOfWeek()), []),
    accountsRead,
    forFinance((id) => listTransactions(id, { since: startOfMonth(), limit: 1000 }), []),
    forFinance((id) => listTransactions(id, { since: startOfPreviousMonth(), limit: 1000 }), []),
    // The tasks that fit this moment (src/lib/task-moment.ts). Never throws.
    sinkDone.then(() => forViewer((id) => loadRightNow(id, now), null)),
    forViewer((id) => listSuggestedHabits(id, { limit: 3 }), []),
    habitsRead,
    forViewer((id) => listProjects(id), []),
    forViewer((id) => listUpcomingCalendarItems(id, { limit: 3 }), []),
    forViewer((id) => listRecentMoods(id, { days: 7 }), []),
    entries8wRead,
    forViewer(
      (id) =>
        listReflections(id, {
          sinceKey: (() => {
            const start = new Date();
            start.setDate(start.getDate() - 60);
            return start.toLocaleDateString("en-CA");
          })(),
          limit: 70,
        }),
      [],
    ),
    allTasksRead,
    wakeRead,
    forViewer((id) => getActiveRhythm(id, "sleep"), null),
    forViewer((id) => listRecentRhythms(id, { limit: 40 }), []),
    forViewer((id) => getCurrentPlace(id), null),
    // Whoop's auto-detected wake data: fetched (external API) only while
    // today's wake is still uncaptured, i.e. exactly while the morning prompt
    // is showing. Degrades to null when not connected / not configured.
    wakeRead.then((wake) =>
      userId && wake && !wake.captured ? getWhoopMorningPrefill(userId) : null,
    ),
    sinkDone.then(() => forOwner((id) => loadCloseoutOffers(id, now), [])),
    sinkDone.then(() => forOwner((id) => loadTidyNotice(id, now), null)),
    // A new job on its first days, and what the old one left open.
    forOwner((id) => getJobSwitch(id), null),
    sinkDone.then(() => forOwner((id) => loadJobLeftovers(id, now), null)),
    sinkDone.then(() => forViewer((id) => getTaskFitPlan(id, now, now), null)),
    // Re-entry after a gap. Cosmetic: falls back to the "not returning" shape.
    forViewer((id) => getLastActivityBefore(id, planDayStart).catch(() => null), null),
    forViewer((id) => listPlannedBlocks(id, planDayStart).catch(() => []), []),
    todayEventsRead,
    todayEventsRead.then((events) =>
      forViewer(
        (id) => listBlockWork(id, events).catch(() => new Map<string, BlockWork>()),
        new Map<string, BlockWork>(),
      ),
    ),
    // The live forecast (cosmetic: an empty day on failure).
    forOwner((id) => getLiveDay(id, now, { formatTime: formatHubTime }), null),
    // "Same as Commute?" is an evening question, one at a time.
    now.getHours() >= 17 ? forOwner((id) => getActivityJoinSuggestions(id, now, 1), []) : Promise.resolve([]),
    // What waits on you in linked project tools (cosmetic: [] on failure).
    forOwner((id) => listProjectNeeds(id, now), []),
    // Projects in Now for the hub module (the board's view: next step, hours).
    forViewer((id) => listBoardProjects(id), []),
    forOwner((id) => getSeason(id), null),
    forOwner((id) => loadConfirmRows(id, now), []),
    // Stops the phone noticed that still need a yes (/app/day).
    stopsFilled.then(() =>
      forOwner(
        (id) => loadDayAsks({ userId: id, financeUserId: financeVisible ? (financeUserId ?? id) : null }, now),
        [],
      ),
    ),
    // Nothing logged and no plan by late morning: draft the day so far from
    // the usual day and the phone's drives and walks. Never throws.
    forOwner((id) => getQuietDay(id, now), null),
    forOwner((id) => loadAgentAddedRows(id, startOfToday()), []),
    stopsFilled.then(() => forOwner((id) => loadPhoneChangeRows(id, startOfToday(), now), [])),
    // The app lock: today's picked tasks and, in the evening, tomorrow's
    // pick. Null unless the phone sends app signals and a lock is on.
    forOwner((id) => loadPhoneLock(id, now), null),
    // Last night's sleep and steps so far, for the glance row's Health tile.
    // Null until the phone has sent something; never throws.
    forOwner((id) => loadHealthGlance(id, now), null),
    // Last night from device use alone (the Mac job), for when Health sent no sleep.
    forOwner((id) => loadSleepEstimate(id, now), null),
    // Low-day mode: today's state, the rest menu, and whether today is a
    // rest day (no low-day offer then). Never throws.
    forOwner((id) => getLowDay(id, todayKey, now), null),
    forOwner((id) => listRestDays(id, weekStart(now)).catch(() => new Set<string>()), new Set<string>()),
    // Mini Josh: how the day is going, as a little character.
    forOwner((id) => loadMiniMe({ userId: id, financeUserId: financeUserId ?? id, financeVisible }, now), null),
    forOwner((id) => listSavedReviews(id, reviewSince), []),
    forOwner((id) => listShippedWeeks(id, reviewSince), new Set<string>()),
    // This week's hours against each goal (src/lib/life-budget.ts). Never throws.
    forOwner((id) => loadBudgetWeek(id, now, now, { light: true }), null),
    context && owner ? loadAppStreak(context, now) : Promise.resolve(null),
    context && owner ? loadGame(context, now) : Promise.resolve(null),
    // Birthdays this week, follow-ups due, people it's been too long with.
    // The Rolodex isn't part of a partner's app.
    forOwner((id) => loadPeopleReminders(id, now), []),
    forOwner((id) => loadPeopleCardExtras(id, now), { topMention: null, todayNames: [] }),
    forOwner((id) => loadWorkTaskTest(id), null),
    // Phone app time today (Shortcuts app automations). Null unless set up
    // and something arrived today; never throws.
    entries8wRead.then((entries) => forOwner((id) => loadPhoneToday(id, entries, now), null)),
    Promise.all([accountsRead, habitsRead]).then(([accountList, habitList]) =>
      forOwner(
        (id) =>
          loadStaleNotices({
            userId: id,
            financeUserId: financeUserId ?? id,
            financeVisible,
            accounts: accountList,
            healthLinkedHabitCount: habitList.filter((habit) => habit.healthMetric).length,
            now,
          }),
        [],
      ),
    ),
    // The move: a tour today or tomorrow, or a lease date this week.
    context && owner
      ? loadApartments(context.homeUserId)
          .then(({ apartments, plan }) => moveNudge(apartments, plan, now))
          .catch(() => null)
      : Promise.resolve(null),
    forOwner((id) => listTrips(id), []),
    forOwner((id) => listProjectTalks(id, now), new Map<string, ProjectTalks>()),
    // The next step of each project in Now, ready to tick, start or book. Never throws.
    forOwner((id) => loadNextSteps(id, now), []),
    // Your own if-then plans (src/lib/if-then.ts). Never throws.
    forOwner((id) => getIfThenPlans(id), null),
    forOwner((id) => listTrials(id), [] as Trial[]),
    forOwner((id) => listDecideBy(id), new Map<string, DecideBy>()),
    forOwner((id) => listDecisions(id), [] as Decision[]),
    // A plan worked out by rules (src/lib/day-builder.ts): tomorrow's from
    // late afternoon, today's in the morning, while the day has none.
    offerDay ? sinkDone.then(() => forOwner((id) => loadDayOffer(id, offerDay, now), null)) : Promise.resolve(null),
    forOwner((id) => loadAutoPlanned(id, now), null),
    // Green days: today's checks and the wall of days. Never throws.
    forOwner((id) => loadDayScore(id, now, TODAY_WEEKS), null),
  ]);
  const projectSeasonStatus = projectSeason ? seasonStatus(projectSeason, now) : null;
  const reviewState = userId && context?.role !== "partner" ? hubReviewState(now, savedReviews) : null;
  const reviewOutcomes =
    reviewState?.kind === "priorities" ? priorityOutcomes(reviewState.review, allTasks) : [];
  const reviewShip = reviewState?.kind === "priorities" ? shipOutcome(reviewState.review, shippedWeeks) : null;
  const todayStart = startOfToday();
  const suggestedTasks = rightNow?.picks.map((pick) => pick.item) ?? [];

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

  // Away from home, say whose clock the times are in ("Central Time").
  const awayZone = sameClock(timezone, homeZone(), now) ? null : zoneName(timezone, now);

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

  const ownerView = owner;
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
  // Morning, day or evening: decides what leads and what waits (_lib/today-moment).
  const moment = dayMoment({
    hour: nowHour,
    morningCompleted: wakeStatus?.morning?.completed ?? false,
    blocksLeft: hubPlanBlocks.some((block) => block.inProgress || !(block.past || block.done || block.deferred)),
  });
  const nowCards = pickNowCards({
    moment,
    sleepState: sleepCardState,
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
  const rightNowList =
    rightNow && rightNow.picks.length > 0 ? (
      <RightNowList
        rows={toRightNowRows(rightNow.picks)}
        line={rightNow.line}
        waiting={rightNow.waiting}
        why={<Why id="right-now" />}
      />
    ) : null;
  const nowSlot = nowCards.map((card) =>
    card === "sleep" ? (
      sleepInForYou ? null : sleepCard
    ) : card === "morning" ? (
      morningCard
    ) : card === "reflect-today" ? (
      reflectToday
    ) : hubPlanBlocks.length > 0 || lowDay?.state.on ? null : (
      // With a plan, the plan card below already says what is next, and the
      // tasks for now are a row in "For you".
      rightNowList && !runningEntry ? (
        <Card as="section" key="right-now">
          <h2 className="mb-1 text-[1rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
            Right now
          </h2>
          {rightNowList}
        </Card>
      ) : (
        <FocusModuleCard key="focus" focus={focus} />
      )
    ),
  );

  // "For you": every small ask of the day as one row in one card.
  const peopleShown =
    peopleReminders.length > 0 || Boolean(peopleExtras.topMention) || peopleExtras.todayNames.length > 0;
  const firstPerson = peopleReminders[0] ? peopleReminderLine(peopleReminders[0]) : null;
  const confirmCount = confirmRows.length + taskCloseRows.length;
  const forYou: ForYouItem[] = [];
  if (staleNotices.length > 0) {
    forYou.push({
      key: "stale",
      icon: "⚠️",
      title: staleNotices.length === 1 ? staleNotices[0]!.title : `${staleNotices.length} sources stopped sending data`,
      detail: "Numbers that use it may be behind",
      needsAnswer: true,
      body: <StaleDataCard notices={staleNotices} />,
    });
  }
  // Something to do in the time the plan leaves open.
  const topPick = rightNow?.picks[0];
  const rightNowLeads = nowCards.includes("focus") && hubPlanBlocks.length === 0;
  if (topPick && rightNowList && !rightNowLeads && !runningEntry && !rightNow.busy && !lowDay?.state.on) {
    forYou.push({
      key: "right-now",
      icon: "👉",
      title: `Now: ${topPick.item.title}`,
      detail: topPick.why,
      needsAnswer: true,
      body: rightNowList,
    });
  }
  const trip = leadTrip(trips, todayKey);
  if (trip && daysBetween(todayKey, trip.startOn) <= TRIP_SOON_DAYS) {
    forYou.push({
      key: "trip",
      icon: "🧳",
      title: trip.name,
      detail: `${tripWhen(trip, todayKey)} · ${tripRange(trip)}`,
      href: "/app/trips",
    });
  }
  // Low day: offered after a short night (rules in src/lib/low-day.ts).
  const lastNightMinutes =
    healthGlance?.sleepMinutes ??
    wakeStatus?.sleepMinutes ??
    (nowHour < 18 && cycleSleep?.endedAt ? cycleSleep.durationMinutes ?? null : null) ??
    // Nothing from Health or a check-in: the devices' quiet stretch (an estimate).
    deviceSleep?.asleepMinutes ??
    null;
  const lowDayIsOn = lowDay?.state.on ?? false;
  // The low day's one must-do: first open Today task, but no work task out of
  // working hours unless it's due.
  const lowDayMustDo = lowDayIsOn && userId
    ? (() => {
        const task = allTasks.find(
          (item) =>
            item.status !== "done" &&
            item.effectiveLane === "today" &&
            okToSuggest(item, now, workTaskTest ?? (() => false)),
        );
        return task ? { id: task.id, title: task.title } : null;
      })()
    : null;
  // Your own plan for what just got in the way, in your words.
  const plannedFor = ifThen
    ? plansForToday({
        state: ifThen,
        goals: (goalBudget?.plans[0]?.goals ?? []).map((goal) => {
          const week = goalBudget?.week?.judged ? goalBudget.week.goals.find((row) => row.id === goal.id) : null;
          return { id: goal.id, name: goal.name, minutes: week?.minutes ?? 0, budgetMinutes: week?.budgetMinutes ?? 0 };
        }),
        day: todayKey,
        now,
        sleepMinutes: lastNightMinutes,
        traveling: tripOn(trips, todayKey) !== null,
        resting: restDaysToday.has(todayKey),
      })
    : [];
  for (const plan of plannedFor) {
    forYou.push({
      key: `if-then-${plan.goalId}`,
      icon: "🧩",
      title: `${triggerNow(plan.trigger)}: ${plan.then}`,
      detail: `Your plan for ${plan.goalName}`,
      needsAnswer: true,
      body: <IfThenRow goalId={plan.goalId} day={todayKey} when={triggerWhen(plan.trigger)} then={plan.then} />,
    });
  }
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
      body: <LowDayOffer line={lowOffer.line} why={<Why id="low-day" />} />,
    });
  }
  if (dayOffer && !(lowDayIsOn && dayOffer.day === todayKey)) {
    const view = toBuiltDayView(dayOffer, now);
    forYou.push({
      key: `plan-${dayOffer.day}`,
      icon: "🗓️",
      title: view.name === "today" ? "A plan for today" : "A plan for tomorrow",
      detail: view.summary,
      needsAnswer: true,
      body: <BuiltDayList view={view} why={<Why id="built-day" />} />,
    });
  }
  if (autoPlanned) {
    forYou.push({
      key: `auto-plan-${autoPlanned.day}`,
      icon: "🗓️",
      title: autoPlanned.tomorrow ? "Tomorrow planned itself" : "Today planned itself",
      detail: `${autoPlanned.blocks} ${autoPlanned.blocks === 1 ? "block" : "blocks"}, as drafts`,
      body: <AutoPlanned day={autoPlanned.day} />,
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
    // Nothing was picked, so today's came from the Today list: one row says
    // where the lock stands and lets him swap them.
    const fromToday = day === "today" && phoneLock.state.auto;
    const closed = phoneLock.state.tasks.filter((task) => task.done).length;
    forYou.push({
      key: "lock-pick",
      icon: "🔒",
      title: fromToday
        ? `${phoneLock.app} is locked: ${closed} of ${phoneLock.state.needed} done`
        : picked.length > 0
          ? `Picked for ${day}`
          : `Pick ${day}'s three`,
      detail:
        picked.length > 0
          ? picked.map((option) => option.title).join(", ")
          : `Closing them opens ${phoneLock.app} for ${LOCK_UNLOCK_MINUTES} minutes`,
      needsAnswer: picked.length === 0,
      body: (
        <LockTaskPicker key={pickDay} dayKey={pickDay} options={options} pickedIds={pickedIds} fromToday={fromToday} />
      ),
    });
  }
  if (phoneLock?.state.status === "tasks" && !(phoneLock.state.auto && phoneLock.pick?.day === "today")) {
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
      icon: "🙂",
      title: `How was ${yesterdayLabel}?`,
      detail: beforeNoon ? "Pick a face before the day gets going" : "Pick a face",
      body: <YesterdayMood dateKey={yesterdayKey} />,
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
  // Projects in Now: one asks at a time (rules + sources: src/lib/project-steps.ts).
  // Quiet on days off and low days, and once one of them is moving; then the
  // list sits under More.
  const projectsQuiet = restDaysToday.has(todayKey) || lowDayIsOn;
  const projectLead = projectsQuiet ? null : pickPush(projectSteps, now);
  if (projectLead) {
    forYou.push({
      key: "project-steps",
      icon: "🧭",
      ...pushHeadline(projectLead.project, now, projectSteps.length - 1),
      body: (
        <ProjectPushRow
          lead={projectLead}
          others={projectSteps.filter((row) => row !== projectLead)}
          now={now}
          restDays={restDaysToday}
        />
      ),
    });
  }
  // Goals: this week's hours, led by the goal furthest from its own.
  if (goalBudget?.week?.judged && goalBudget.week.restDays < 7) {
    const goal = neediestGoal(goalBudget.week);
    forYou.push({
      key: "goals",
      icon: "🎯",
      title: goal ? `${goal.name}: ${goal.minutes > 0 ? goalHours(goal.minutes) : "0h"} of ${goalHours(goal.budgetMinutes)}` : "Every goal got its hours",
      detail: goal ? goal.line : "this week",
      href: "/app/goals",
    });
  }
  // The two-week trial: a quiet line while it runs, a question once it's over.
  const trial = openTrial(trials);
  const trialState = trial ? trialProgress(trial, todayKey) : null;
  if (trial && trialState && !restDaysToday.has(todayKey)) {
    forYou.push({
      key: "trial",
      icon: "🧪",
      title: trialState.over ? `Did it work? ${trial.idea}` : `Trying: ${trial.idea}`,
      detail: trialState.over ? "Two weeks are up" : trialState.day < 1 ? "Starts tomorrow" : `Day ${trialState.day} of ${TRIAL_DAYS}`,
      needsAnswer: trialState.over || undefined,
      href: "/app/insights/trial",
    });
  }
  // Dates you set yourself: go on or not, and how a big decision turned out.
  if (!restDaysToday.has(todayKey)) {
    const working = boardProjects.filter((project) => project.status !== "paused" && project.status !== "done");
    for (const { project, row } of decideByDue(decideBy, working, todayKey)) {
      forYou.push({
        key: `decide-by-${project.id}`,
        icon: "🚦",
        title: `${project.name}: go on?`,
        detail: "Your decide-by date",
        needsAnswer: true,
        body: <DecideByAsk projectId={project.id} sign={row.sign} on={row.on} />,
      });
    }
    for (const row of decisionsDue(decisions, todayKey).slice(0, 1)) {
      forYou.push({
        key: `decision-${row.id}`,
        icon: "🔮",
        title: `How did it turn out? ${row.decision}`,
        detail: "The day you picked to look back",
        needsAnswer: true,
        body: <CheckDecision id={row.id} expect={row.expect} sure={row.sure} />,
      });
    }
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
  // Outside conversations a project still wants this week (src/lib/project-talks.ts).
  const awayToday = tripOn(trips, todayKey) !== null;
  const talkAsk = awayToday ? null : talksToAsk(boardProjects, projectTalks, now);
  if (talkAsk) {
    forYou.push({
      key: "project-talks",
      icon: "💬",
      title: `Talk to someone about ${talkAsk.project.name}`,
      detail: talkCount(talkAsk.talks),
      href: `/app/projects/${talkAsk.project.id}`,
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
  if (moveRow) {
    forYou.push({ key: "move", icon: "🏢", ...moveRow, href: "/app/home/apartments" });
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
  const jobDay = jobSwitch ? daysIntoJob(jobSwitch, todayKey) : null;
  if (jobSwitch && jobDay !== null && jobDay < NEW_JOB_ROW_DAYS) {
    forYou.push({
      key: "new-job",
      icon: "🎒",
      title: jobDay === 0 ? `First day at ${jobSwitch.to}` : `Your first week at ${jobSwitch.to}`,
      detail: "Work is set up for it, start here",
      href: "/app/work",
    });
  }
  if (jobLeftovers) {
    forYou.push({
      key: "job-leftovers",
      icon: "📦",
      title: `${jobLeftovers.job} is done`,
      detail: `${jobLeftovers.rows.length} of its tasks still open`,
      needsAnswer: true,
      body: <JobLeftoversCard job={jobLeftovers.job} rows={jobLeftovers.rows} />,
    });
  }
  if (tidyNotice) {
    forYou.push({
      key: "tidy",
      icon: "🧹",
      title: tidyHeadline(tidyNotice.rows),
      detail: tidyNotice.job ? `Left over from ${tidyNotice.job}` : "Untouched for a while, moved down",
      body: <TidyTasksCard eventId={tidyNotice.eventId} rows={tidyNotice.rows} job={tidyNotice.job} />,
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

  const weekday = now.getDay();
  const asks = arrangeForYou(forYou, {
    moment,
    dayOff: weekday === 0 || weekday === 6 || restDaysToday.has(todayKey),
  });
  const blockRunning = !lowDayIsOn && hubPlanBlocks.some((block) => block.inProgress && !block.done);
  // Too late in the evening to make the day a small one.
  const showLowDaySwitch = Boolean(lowDay) && !lowDayIsOn && !lowOffer && moment !== "evening";
  const planCard = userId && !lowDayIsOn ? (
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
  ) : null;

  return (
    // Wide screens: the page breaks out of the reading column so the day
    // (left) and everything that wants a look (right) sit side by side.
    <div className="space-y-5 sm:space-y-6 xl:-mx-[110px]">
      <HubHeader
        todayLong={awayZone ? `${todayLong} · ${awayZone}` : todayLong}
        placeLine={
          currentPlace
            ? `${currentPlace.place} since ${currentPlace.since.toLocaleTimeString(
                "en-US",
                { hour: "numeric", minute: "2-digit", timeZone: timezone },
              )}`
            : null
        }
      />

      {/* How green the day is, in one line. Opens to the checks. */}
      {dayScore ? <GreenDayCard key={todayKey} {...dayScore} why={<Why id="green-day" className="mt-2" />} /> : null}

      {returnState.isReturning ? (
        <ReturnCard
          awayDays={returnState.awayDays}
          hasPlanToday={todayPlan.length > 0}
        />
      ) : null}

      <div className="space-y-5 sm:space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start xl:gap-8 xl:space-y-0">
      <div className="min-w-0 space-y-5 sm:space-y-6" data-testid="today-main">
      {lowDay && lowDayIsOn ? (
        <LowDayCard
          view={{
            done: [...lowDay.state.done],
            mustDo: lowDayMustDo,
            restMenu: lowDay.restMenu,
            restPick: restPickForDay(lowDay.restMenu, todayKey),
            quote: quoteForLowDay(todayKey),
          }}
        />
      ) : null}

      {/* A block that's running leads, whatever the hour. */}
      {blockRunning ? planCard : null}

      {/* Now: only what fits this hour (focus, sleep, morning or reflection). */}
      {userId ? (
        nowSlot.some(Boolean) ? <div className="space-y-3 empty:hidden">{nowSlot}</div> : null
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
      {blockRunning ? null : planCard}

      {/* The day in a few numbers: time, habits, this week, phone, money. */}
      <GlanceRow
        moment={moment}
        // The strip at the top already has the habits.
        lines={dayScore ? digest.lines.filter((line) => line.key !== "habits") : digest.lines}
        green={dayScore?.grid ?? null}
        streak={appStreak}
        phone={phoneToday ? { headline: phoneToday.headline, summary: phoneToday.summary } : null}
        health={
          // No night from Health or a log: show the phone's estimate, marked as one.
          deviceSleep && believableNight(deviceSleep) && healthGlance?.sleepMinutes == null
            ? {
                stepsToday: healthGlance?.stepsToday ?? null,
                mealsToday: healthGlance?.mealsToday ?? 0,
                sleepMinutes: deviceSleep.asleepMinutes,
                sleepEstimated: true,
              }
            : healthGlance
        }
      />

      {sameNameOffers.length > 0 ? <SameActivityCard suggestions={sameNameOffers} /> : null}

      </div>
      <div className="min-w-0 space-y-5 sm:space-y-6" data-testid="today-side">
      <ForYouList
        items={asks.shown}
        rest={asks.rest}
        // Looking back is for the evening.
        footer={moment === "evening" && insightOfTheDay ? <InsightOfTheDayCard insight={insightOfTheDay} variant="footer" /> : null}
      />

      {/* After the day itself: how it's going, not what to do. */}
      {miniMe ? (
        <MiniMeCard
          view={miniMe}
          quote={quoteWhenDrifting({
            stage: miniMe.stage,
            focusBuilding: miniMe.focus.building,
            dayKey: todayKey,
            hour: nowHour,
          })}
        />
      ) : null}
      {game || appStreak || showLowDaySwitch ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
          {game ? (
            <GameLines
              layout="inline"
              milestone={game.milestones ? milestoneLine(game.milestones) : null}
              wins={game.wins ? winsLine(game.wins) : null}
              challenge={game.challenge}
              shared={game.shared ? sharedWeekLine(game.shared) : null}
              habits={allHabits.map((habit) => ({ id: habit.id, title: habit.title }))}
              canChallenge
            />
          ) : null}
          {appStreak ? <RestToday view={appStreak} /> : null}
          {showLowDaySwitch ? <LowDaySwitch /> : null}
        </div>
      ) : null}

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
        {moment === "evening" ? null : <InsightOfTheDayCard insight={insightOfTheDay} />}

        {nowCards.includes("reflect-today") ? null : reflectToday}

        {userId && !nowCards.includes("sleep") && sleepCardState !== "none" ? sleepCard : null}

        {projectLead ? null : (
          <ProjectsProgressSection rows={projectSteps} now={now} restDays={restDaysToday} quiet={projectsQuiet} />
        )}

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
