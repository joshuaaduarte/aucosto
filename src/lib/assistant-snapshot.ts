// Assistant-facing snapshot: a single read-only aggregation of "what is true
// right now" across every tool, assembled entirely from existing services.
// No DB access happens here — every field is derived from data the service
// layer already returns. This is a control panel, not a coach: no prose,
// no recommendations, just facts and binary flags.
//
// Resilience: this is a composite read over ~20 service calls. Per
// docs/lessons.md #4 ("layout reads must never throw"), one failing service
// degrades its section to empty/null — logged server-side and reported in
// `degradedSections` — instead of 500ing the whole response.

import "server-only";

import { describeEventType } from "@/lib/event-types";
import { dayKey } from "@/lib/reflect";
import { habitWeekConsistency } from "@/lib/habits";
import { startOfToday } from "@/lib/time";
import { sumDurations } from "@/lib/time-summary";
import { listCalendarItems } from "@/lib/services/calendar";
import { listBlockWork } from "@/lib/services/time-calendar";
import { isBlockClosed, type BlockWork } from "@/lib/block-work";
import { listDoItems } from "@/lib/services/do";
import { listRecentEvents } from "@/lib/services/events";
import { getAppLock, getPhoneDaySummary, getPhoneNudgeView } from "@/lib/services/phone";
import { getLockTasks } from "@/lib/services/app-lock";
import { lockDayLine } from "@/lib/app-lock";
import { headlineText } from "@/lib/phone-nudges";
import { loadHealthDay, type HealthDayRead } from "@/lib/health-confirmations";
import { loadDayScore } from "@/lib/day-score-data";
import { loadGame } from "@/lib/game-data";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
import { challengeLine, milestoneLine, winsLine } from "@/lib/game";
import { listHabits } from "@/lib/services/habits";
import { listAccounts } from "@/lib/services/finance";
import { boardSectionOf, budgetPace, type BoardSectionKey } from "@/lib/projects";
import { listBoardProjects } from "@/lib/services/projects";
import {
  listProjectPlanSummaries,
} from "@/lib/services/project-planning";
import {
  getUpcomingBirthdays,
  getDueFollowUps,
  getRecentlyMentioned,
  listUnresolvedMentions,
  type BirthdaySummary,
  type FollowUpSummary,
  type RecentMentionSummary,
} from "@/lib/services/rolodex";
import { listKeepInTouchStatuses } from "@/lib/services/rolodex-reminders";
import {
  listRecentInsights,
} from "@/lib/services/captured-insights";
import {
  getWorkAssistantSummary,
  type WorkAssistantSummary,
} from "@/lib/services/work";
import { getReflection } from "@/lib/services/reflect";
import { getUserProfile } from "@/lib/services/user";
import { getTodayWakeStatus } from "@/lib/services/rhythms";
import { getRunningTimerCheck } from "@/lib/services/time-durations";
import {
  getRunningEntry,
  listCompletedSince,
  listEntriesBetween,
} from "@/lib/services/time";
import {
  computeSignals,
  computeBriefing,
  resolveTimezone,
  type Signals,
  type Briefing,
} from "@/lib/assistant-signals";

export type AssistantSnapshot = {
  generatedAt: string;
  user: {
    timezone: string;
    displayName: string;
  };

  facts: {
    today: {
      date: string;
      localTime: string; // "HH:MM" 24h
      /** On a trip, or a day marked as rest. */
      restDay: boolean;
      wokeUpAt: string | null; // "HH:MM" 24h

      calendar: {
        items: {
          title: string;
          /** A holiday or birthday: not hours of plans. */
          allDay: boolean;
          startTime: string;
          endTime: string;
          durationMinutes: number;
          /** Marked done, or worked: finished time is linked to it. */
          done: boolean;
          /** Finished time linked to the block (TimeEntry.calendarEventId). */
          workedMinutes: number;
          type: string;
        }[];
        totalScheduledMinutes: number;
        nextEvent: {
          title: string;
          startsAt: string;
          minutesUntil: number;
          durationMinutes: number;
        } | null;
      };

      time: {
        runningTimer: {
          title: string;
          category: string | null;
          startedAt: string;
          elapsedMinutes: number;
          /**
           * When to ask "still on this?": planned length + 15 min, or a
           * quarter past the usual length once there are 8+ real sessions,
           * else 4 hours. `overdue` = past it now.
           */
          checkAt: string | null;
          checkReason: "plan" | "history" | "fallback" | null;
          plannedMinutes: number | null;
          usualMinutes: number | null;
          overdue: boolean;
        } | null;
        entries: {
          title: string;
          category: string | null;
          durationMinutes: number;
          startedAt: string;
          endedAt: string;
        }[];
        totalTrackedMinutes: number;
      };

      tasks: {
        open: {
          id?: string;
          title: string;
          lane: string;
          projectName: string | null;
          /** Where it shows today: the lane moved by its dates ("upcoming" = waiting for startOn). */
          effectiveLane?: string;
          startOn?: string | null;
          dueOn?: string | null;
          repeat?: string | null;
        }[];
        completedCount: number;
        openCount: number;
      };

      habits: {
        items: {
          name: string;
          done: boolean;
          streak: number;
          target: string;
          bucket: string;
          scheduledToday: boolean;
        }[];
        completedCount: number;
        totalCount: number;
      };

      projects: {
        name: string;
        /** Board status: active / final_push (= Now), ongoing, paused (parked), exploring (idea shelf). */
        status: string;
        /** "now" | "ongoing" | "parked" | "shelf" — plan the day from "now". */
        section: string;
        momentum: "strong" | "slowing" | "stalled" | "none";
        lastWorkedDaysAgo: number | null;
        openTaskCount: number;
        nextAction: string | null;
        /** One line: what finished looks like. */
        doneWhen: string | null;
        /** Minutes linked to the project this week (Mon–now). */
        weekMinutes: number;
        /** Hours-per-week budget × 60, or null. */
        weeklyBudgetMinutes: number | null;
        /** Honest pace against the budget, e.g. "Behind: 42m of 7h this week, about 3h by now". Null without a budget. */
        pace: string | null;
        /** Now: the finish date. Parked: the date to look again. YYYY-MM-DD. */
        targetDate: string | null;
        blockers: string[];
        /** A project in Now with no next step. */
        missingNextAction: boolean;
      }[];

      recentEvents: { label: string; tool: string; at: string }[];

      /**
       * Phone app time today (iPhone Shortcuts app automations), and the part
       * of it that happened while a timer ran. Null until the phone has sent
       * its first app signal.
       */
      phone: {
        totalMinutes: number;
        apps: { app: string; minutes: number }[];
        duringTrackedMinutes: number;
        duringEntries: { label: string; minutes: number; apps: string[] }[];
        /**
         * The blunt line Today shows: top app, times opened, vs a usual day
         * by now, and the pause screen's skips ("Instagram 2h 10m · opened
         * 31× · 2.1× your usual by now"). Null when nothing today.
         */
        headline: string | null;
        topApp: { app: string; minutes: number; opens: number; usualMinutesByNow: number | null } | null;
        /** Times each app was opened today (sessions started), most first. */
        opens: { app: string; count: number }[];
        /** The iPhone pause before watched apps: times shown, times "Don't open" won. */
        pauses: { shown: number; skipped: number };
        /** Minutes today from sessions that never got a "closed" signal (totals may run long). */
        noCloseMinutes: number;
      } | null;

      /**
       * Apple Health for today as the iPhone app sent it: last night's sleep
       * (bed, wake, minutes asleep), steps, exercise minutes, workouts and
       * mindful sessions, and when the phone last synced. The phone only
       * sends when the app is opened, so check `lastSyncAt` before reading a
       * null as "nothing happened". Other days: GET /api/assistant/health.
       */
      health: HealthDayRead | null;

      /**
       * The game layer as Today shows it: finished things this week vs the
       * owner's usual, the running 7-day challenge (start one with
       * start_challenge only when asked) and a milestone reached today.
       */
      game: {
        wins: string | null;
        challenge: string | null;
        challengeDoneToday: boolean | null;
        milestone: string | null;
      } | null;

      /**
       * Green days: the day's habits plus one sitting of 30+ minutes of
       * Dash or a workout;
       * green at 70% (4 of 5). `left` is what's still open today.
       */
      dayScore: { done: number; total: number; green: boolean; left: string[]; greenDaysThisWeek: number } | null;

      /**
       * Low-day mode: on = today is a deliberately tiny day (shower, coffee,
       * one 25-minute block, a walk, one must-do). Plan and check in against
       * that list, not the full plan. Switch with set_low_day.
       */
      lowDay: { on: boolean; stepsDone: string[]; complete: boolean } | null;
    };

    yesterday: {
      trackedMinutes: number;
      completedTasks: number;
      habitsCompleted: number;
      habitsTotal: number;
      reflection: { mood: number | null; note: string | null } | null;
    };

    week: {
      totalTrackedMinutes: number;
      avgDailyMinutes: number;
      habitConsistency: {
        name: string;
        /** 0–100 smoothed habit strength (forgiving of single misses). */
        strength: number;
        doneCount: number;
        scheduledCount: number;
        pct: number;
      }[];
    };

    finance: {
      visible: boolean;
      summary: string | null;
      /** Days since any account's balance was last updated; null = none. */
      balanceAgeDays: number | null;
    };

    rolodex: {
      upcomingBirthdays: BirthdaySummary[];
      dueFollowUps: FollowUpSummary[];
      recentlyMentioned: RecentMentionSummary[];
      unresolvedMentionCount: number;
      /** People past their keep-in-touch cadence, most overdue first. */
      keepInTouchDue: Array<{
        personId: string;
        name: string;
        cadenceDays: number;
        daysSince: number | null;
        overdueBy: number;
        /** True when no cadence was set: cadenceDays is the usual gap learned from contact history. */
        learned: boolean;
      }>;
    };

    /** Work Hub rollup (Lucid): meetings, must-dos, waiting/decision counts. */
    work: WorkAssistantSummary | null;

    recentInsights: Array<{ text: string; sourceTool: string; occurredAt: string }>;
  };

  signals: Signals;
  briefing: Briefing;

  /**
   * Labels of sections whose service call threw and was degraded to
   * empty/null for this response. Consumers should treat a degraded section
   * as "unknown", not "genuinely empty".
   */
  degradedSections: string[];
};

function toHHMM(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function minutesBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));
}

function daysAgo(value: Date | null, now: Date): number | null {
  if (!value) return null;
  const startOfDay = (d: Date) => {
    const next = new Date(d);
    next.setHours(0, 0, 0, 0);
    return next;
  };
  return Math.round(
    (startOfDay(now).getTime() - startOfDay(value).getTime()) / 86_400_000,
  );
}

function calendarItemType(sourceTool: string | null): string {
  if (sourceTool === "do") return "task";
  if (sourceTool === "habit") return "habit";
  return "block";
}

export async function buildAssistantSnapshot(
  userId: string,
  options: { financeUserId?: string } = {},
): Promise<AssistantSnapshot> {
  // Finance may live on the household's shared data user (see household.ts).
  const financeUserId = options.financeUserId ?? userId;
  const now = new Date();
  const todayStart = startOfToday();
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const todayKey = dayKey(now);
  const yesterdayKey = dayKey(yesterdayStart);

  // One failing service must never take down the composite: each section
  // degrades to its fallback, the failure is logged, and the label lands in
  // `degradedSections` so consumers can tell "unknown" from "empty".
  const degradedSections: string[] = [];
  async function section<T>(
    label: string,
    fallback: T,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      console.error(
        `[assistant-snapshot] section "${label}" failed; degrading`,
        error,
      );
      degradedSections.push(label);
      return fallback;
    }
  }

  const [
    runningEntry,
    todayCalendarItems,
    todayCompletedEntries,
    yesterdayEntries,
    last7DaysEntries,
    allDoItems,
    allHabits,
    boardProjects,
    recentEvents,
    wakeStatus,
    yesterdayReflection,
    userRecord,
    financeAccounts,
    projectPlanSummaries,
    upcomingBirthdays,
    dueFollowUps,
    recentlyMentioned,
    unresolvedMentions,
    keepInTouch,
    recentCapturedInsights,
    workSummary,
    restDays,
  ] = await Promise.all([
    section("time.running", null, () => getRunningEntry(userId)),
    section("calendar.today", [], () =>
      listCalendarItems(userId, { from: todayStart, to: tomorrowStart }),
    ),
    section("time.completedToday", [], () =>
      listCompletedSince(userId, todayStart),
    ),
    section("time.yesterday", [], () =>
      listEntriesBetween(userId, { from: yesterdayStart, to: todayStart }),
    ),
    section("time.week", [], () =>
      listEntriesBetween(userId, { from: sevenDaysAgo, to: now }),
    ),
    section("do.items", [], () => listDoItems(userId, { includeDone: true })),
    section("habits", [], () => listHabits(userId)),
    section("projects.board", [], () => listBoardProjects(userId)),
    section("events.recent", [], () => listRecentEvents(userId, { limit: 10 })),
    section("rhythms.wake", null, () => getTodayWakeStatus(userId)),
    section("reflect.yesterday", null, () => getReflection(userId, yesterdayKey)),
    section("user.profile", null, () => getUserProfile(userId)),
    section("finance.accounts", [], () => listAccounts(financeUserId)),
    section("projects.plans", [], () => listProjectPlanSummaries(userId)),
    section("rolodex.birthdays", [], () => getUpcomingBirthdays(userId)),
    section("rolodex.followUps", [], () => getDueFollowUps(userId)),
    section("rolodex.mentions", [], () => getRecentlyMentioned(userId)),
    section("rolodex.unresolved", [], () => listUnresolvedMentions(userId)),
    section("rolodex.keepInTouch", [], () => listKeepInTouchStatuses(userId, now)),
    section("insights.recent", [], () =>
      listRecentInsights(userId, { limit: 5 }),
    ),
    section("work.summary", null, () => getWorkAssistantSummary(userId)),
    section("streaks.restDays", new Set<string>(), () => listRestDays(userId, todayStart)),
  ]);

  const financeVisible = userRecord?.financeVisible ?? false;
  // The owner's current zone (src/lib/server-zone.ts); instrumentation.ts
  // sets process.env.TZ unconditionally from APP_TIMEZONE or "America/Los_Angeles"
  // before any request is handled. getHours()/getMinutes() below are correct because
  // of this pin.
  const userTimezone = resolveTimezone();
  const displayName = userRecord?.name ?? "Joshua";

  // ── today.calendar ──────────────────────────────────────────────────────
  // Blocks close themselves: finished linked time counts a block done
  // (derived, never written to CalendarItem.status).
  const blockWork = await section("calendar.work", new Map<string, BlockWork>(), () =>
    listBlockWork(userId, todayCalendarItems),
  );
  const calendarItems = todayCalendarItems.map((item) => ({
    title: item.title,
    allDay: item.allDay,
    startTime: toHHMM(item.startsAt),
    endTime: toHHMM(item.endsAt),
    durationMinutes: minutesBetween(item.startsAt, item.endsAt),
    done: isBlockClosed(item.status, blockWork.get(item.id)),
    workedMinutes: blockWork.get(item.id)?.workedMinutes ?? 0,
    type: calendarItemType(item.sourceTool),
  }));
  const totalScheduledMinutes = calendarItems.reduce(
    // A holiday isn't 24 hours of plans.
    (sum, item) => sum + (item.allDay ? 0 : item.durationMinutes),
    0,
  );

  const nextCalendarItem = todayCalendarItems
    .filter((item) => !item.allDay && item.startsAt > now && !isBlockClosed(item.status, blockWork.get(item.id)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  const nextEvent = nextCalendarItem
    ? {
        title: nextCalendarItem.title,
        startsAt: nextCalendarItem.startsAt.toISOString(),
        minutesUntil: minutesBetween(now, nextCalendarItem.startsAt),
        durationMinutes: minutesBetween(
          nextCalendarItem.startsAt,
          nextCalendarItem.endsAt,
        ),
      }
    : null;

  // ── today.time ──────────────────────────────────────────────────────────
  const runningCheck = runningEntry
    ? await section("time.runningCheck", null, () =>
        getRunningTimerCheck(userId, runningEntry, now),
      )
    : null;
  const runningTimer = runningEntry
    ? {
        title: runningEntry.label,
        category: runningEntry.category,
        startedAt: runningEntry.startedAt.toISOString(),
        elapsedMinutes: minutesBetween(runningEntry.startedAt, now),
        checkAt: runningCheck ? runningCheck.checkAt.toISOString() : null,
        checkReason: runningCheck?.reason ?? null,
        plannedMinutes: runningCheck?.plannedMinutes ?? null,
        usualMinutes: runningCheck?.usualMinutes ?? null,
        overdue: runningCheck?.overdue ?? false,
      }
    : null;

  const timeEntries = todayCompletedEntries.map((entry) => ({
    title: entry.label,
    category: entry.category,
    startedAt: entry.startedAt.toISOString(),
    endedAt: entry.endedAt!.toISOString(),
    durationMinutes: minutesBetween(entry.startedAt, entry.endedAt!),
  }));
  const runningTodayMinutes =
    runningEntry && runningEntry.startedAt >= todayStart
      ? minutesBetween(runningEntry.startedAt, now)
      : 0;
  const totalTrackedMinutes =
    Math.round(sumDurations(todayCompletedEntries) / 60000) + runningTodayMinutes;

  // ── today.tasks ─────────────────────────────────────────────────────────
  const openDoItems = allDoItems.filter((item) => item.status !== "done");
  const openTasks = openDoItems.map((item) => ({
    id: item.id,
    title: item.title,
    lane: item.lane,
    projectName: item.projectName,
    effectiveLane: item.effectiveLane,
    startOn: item.startOn,
    dueOn: item.dueOn,
    repeat: item.repeat,
  }));
  const completedTasksCount = allDoItems.filter(
    (item) => item.completedAt && dayKey(item.completedAt) === todayKey,
  ).length;

  // ── today.habits ─────────────────────────────────────────────────────────
  const habitsToday = allHabits.map((habit) => ({
    name: habit.title,
    done: habit.completedToday,
    streak: habit.currentStreak,
    target: habit.targetLabel,
    bucket: habit.bucket ?? "general",
    scheduledToday: habit.dueToday,
  }));
  const dueTodayHabits = allHabits.filter((habit) => habit.dueToday);
  const habitsCompleted = dueTodayHabits.filter((h) => h.completedToday).length;
  const habitsTotal = dueTodayHabits.length;

  // ── today.projects ───────────────────────────────────────────────────────
  const SECTION_ORDER: Record<BoardSectionKey, number> = { now: 0, ongoing: 1, parked: 2, shelf: 3, done: 4 };
  const planByProjectId = new Map(
    projectPlanSummaries.map((p) => [p.projectId, p]),
  );
  const projects = boardProjects
    .filter((project) => project.status !== "done")
    .sort((a, b) => SECTION_ORDER[boardSectionOf(a.status)] - SECTION_ORDER[boardSectionOf(b.status)])
    .map((project) => {
      const plan = planByProjectId.get(project.id);
      const section = boardSectionOf(project.status);
      return {
        name: project.name,
        status: project.status,
        section,
        momentum: (project.momentum
          ? project.momentum.level === "alive"
            ? "strong"
            : project.momentum.level
          : "none") as "strong" | "slowing" | "stalled" | "none",
        lastWorkedDaysAgo: daysAgo(project.lastWorkedAt, now),
        openTaskCount: project.openTaskCount,
        // The board's next step: stored, or the first open linked Do task.
        nextAction: project.nextAction,
        doneWhen: plan?.goal ?? null,
        weekMinutes: project.weekMinutes,
        weeklyBudgetMinutes: project.timeBudgetMinutes,
        pace:
          budgetPace({ weekMinutes: project.weekMinutes, budgetMinutes: project.timeBudgetMinutes, now, restDays })?.line ??
          null,
        targetDate: project.targetDate ? project.targetDate.toLocaleDateString("en-CA") : null,
        blockers: plan?.blockers ?? [],
        missingNextAction: section === "now" && !project.nextAction,
      };
    });

  // ── today.phone ──────────────────────────────────────────────────────────
  const phoneEntries = runningEntry ? [...todayCompletedEntries, runningEntry] : todayCompletedEntries;
  const phoneSummary = await section("phone.today", null, () =>
    getPhoneDaySummary(userId, phoneEntries, now),
  );
  const phoneNudges = await section("phone.nudges", null, () => getPhoneNudgeView(userId, now));
  const phoneLock = await section("phone.lock", null, () => getAppLock(userId, now));
  const lockTomorrow = await section("phone.lockTomorrow", [], () => getLockTasks(userId, dayKey(tomorrowStart)));
  const healthToday = await section("health.today", null, () => loadHealthDay(userId, todayKey));
  const gameToday = await section("game.today", null, async () => {
    const game = await loadGame(
      { effectiveUserId: userId, householdUserId: null, householdId: null, isDemoMode: false, role: "owner" },
      now,
    );
    return {
      wins: game.wins ? winsLine(game.wins) : null,
      challenge: game.challenge ? challengeLine(game.challenge) : null,
      challengeDoneToday: game.challenge ? game.challenge.doneToday : null,
      milestone: game.milestones ? milestoneLine(game.milestones) : null,
    };
  });
  const dayScore = await section("game.dayScore", null, async () => {
    const view = await loadDayScore(userId, now, 1);
    if (!view) return null;
    const { done, total, level } = view.today;
    return {
      done,
      total,
      green: level >= 3,
      left: view.checks.filter((check) => !check.done).map((check) => check.title),
      greenDaysThisWeek: view.grid.greenThisWeek,
    };
  });
  const lowDayToday = await section("lowDay.today", null, async () => {
    const view = await getLowDay(userId, todayKey, now);
    return { on: view.state.on, stepsDone: [...view.state.done], complete: view.state.complete };
  });
  const phoneToday = phoneSummary
    ? {
        totalMinutes: phoneSummary.totalMinutes,
        apps: phoneSummary.apps
          .filter((a) => a.minutes > 0)
          .map((a) => ({ app: a.app, minutes: a.minutes })),
        duringTrackedMinutes: phoneSummary.duringTrackedMinutes,
        duringEntries: phoneSummary.duringEntries.map((e) => ({
          label: e.label,
          minutes: e.minutes,
          apps: e.apps.map((a) => a.app),
        })),
        headline: phoneNudges?.headline ? headlineText(phoneNudges.headline) : null,
        topApp: phoneNudges?.headline
          ? {
              app: phoneNudges.headline.app,
              minutes: phoneNudges.headline.minutes,
              opens: phoneNudges.headline.opens,
              usualMinutesByNow: phoneNudges.headline.usualMinutes,
            }
          : null,
        opens: phoneNudges?.opensToday ?? [],
        noCloseMinutes: phoneNudges?.noCloseMinutesToday ?? 0,
        pauses: {
          shown: phoneNudges?.headline?.pausesShown ?? 0,
          skipped: phoneNudges?.headline?.pausesSkipped ?? 0,
        },
        // The app lock: tasks picked today that open Instagram, and emergency unlocks.
        lock:
          phoneLock && phoneLock.status !== "off"
            ? {
                status: phoneLock.status,
                line: lockDayLine(phoneLock),
                /** True: nothing was picked, so these are the top of his Today list. */
                fromTodayList: phoneLock.auto,
                tasks: phoneLock.tasks.map((task) => ({ title: task.title, done: task.done })),
                earnedMinutes: phoneLock.earnedMinutes,
                minutesLeft: phoneLock.minutesLeft,
                emergencyUnlocks: phoneLock.emergencies.map((at) => at.toISOString()),
                pickedForTomorrow: lockTomorrow.map((task) => task.title),
              }
            : null,
      }
    : null;

  // ── today.recentEvents ───────────────────────────────────────────────────
  const recentEventRows = recentEvents.map((event) => ({
    label: describeEventType(event.type),
    tool: event.tool,
    at: event.at.toISOString(),
  }));

  // ── yesterday ────────────────────────────────────────────────────────────
  const yesterdayTrackedMinutes = Math.round(sumDurations(yesterdayEntries) / 60000);
  const yesterdayCompletedTasks = allDoItems.filter(
    (item) => item.completedAt && dayKey(item.completedAt) === yesterdayKey,
  ).length;
  const yesterdayHabitDays = allHabits.map((habit) =>
    habit.recentDays.find((day) => day.dateKey === yesterdayKey),
  );
  const yesterdayHabitsTotal = yesterdayHabitDays.filter((day) => day?.due).length;
  const yesterdayHabitsCompleted = yesterdayHabitDays.filter(
    (day) => day?.due && day.completed,
  ).length;
  const yesterdayReflectionSummary = yesterdayReflection
    ? {
        mood: yesterdayReflection.mood,
        note: yesterdayReflection.wentWell ?? yesterdayReflection.freeNotes,
      }
    : null;

  // ── week ─────────────────────────────────────────────────────────────────
  const last7TrackedMinutes =
    Math.round(sumDurations(last7DaysEntries) / 60000) + runningTodayMinutes;
  const avgDailyMinutes = Math.round(last7TrackedMinutes / 7);
  // Parked ("later") habits would read as constant misses — leave them out.
  const habitConsistency = allHabits.filter((habit) => habit.focus !== "later").map((habit) => ({
    name: habit.title,
    strength: habit.strength,
    ...habitWeekConsistency(habit, habit.recentDays.slice(-7)),
  }));

  // ── finance ──────────────────────────────────────────────────────────────
  let financeSummary: string | null = null;
  let financeBalanceAgeDays: number | null = null;
  if (financeVisible) {
    const accountCount = financeAccounts.length;
    if (accountCount > 0) {
      const lastSync = financeAccounts.reduce(
        (latest, acc) =>
          acc.balanceUpdatedAt > latest ? acc.balanceUpdatedAt : latest,
        financeAccounts[0]!.balanceUpdatedAt,
      );
      const syncDaysAgo = daysAgo(lastSync, now) ?? 0;
      const syncLabel =
        syncDaysAgo === 0
          ? "balances updated today"
          : syncDaysAgo === 1
            ? "balances last updated 1 day ago"
            : `balances last updated ${syncDaysAgo} days ago`;
      financeBalanceAgeDays = syncDaysAgo;
      financeSummary = `${accountCount} account${accountCount !== 1 ? "s" : ""} · ${syncLabel}`;
    }
  }

  // ── assemble facts ────────────────────────────────────────────────────────
  const facts = {
    today: {
      date: todayKey,
      localTime: toHHMM(now),
      restDay: restDays.has(todayKey),
      wokeUpAt: wakeStatus?.wakeTime ?? null,
      calendar: {
        items: calendarItems,
        totalScheduledMinutes,
        nextEvent,
      },
      time: {
        runningTimer,
        entries: timeEntries,
        totalTrackedMinutes,
      },
      tasks: {
        open: openTasks,
        completedCount: completedTasksCount,
        openCount: openTasks.length,
      },
      habits: {
        items: habitsToday,
        completedCount: habitsCompleted,
        totalCount: habitsTotal,
      },
      projects,
      recentEvents: recentEventRows,
      phone: phoneToday,
      health: healthToday,
      game: gameToday,
      dayScore,
      lowDay: lowDayToday,
    },
    yesterday: {
      trackedMinutes: yesterdayTrackedMinutes,
      completedTasks: yesterdayCompletedTasks,
      habitsCompleted: yesterdayHabitsCompleted,
      habitsTotal: yesterdayHabitsTotal,
      reflection: yesterdayReflectionSummary,
    },
    week: {
      totalTrackedMinutes: last7TrackedMinutes,
      avgDailyMinutes,
      habitConsistency,
    },
    finance: {
      visible: financeVisible,
      summary: financeSummary,
      balanceAgeDays: financeBalanceAgeDays,
    },

    rolodex: {
      upcomingBirthdays,
      dueFollowUps,
      recentlyMentioned,
      unresolvedMentionCount: unresolvedMentions.length,
      keepInTouchDue: keepInTouch
        .filter((status) => status.overdueBy >= 0)
        .map(({ personId, name, cadenceDays, daysSince, overdueBy, learned }) => ({
          personId,
          name,
          cadenceDays,
          daysSince,
          overdueBy,
          learned: !!learned,
        })),
    },

    work: workSummary,

    recentInsights: recentCapturedInsights.map((i) => ({
      text: i.text,
      sourceTool: i.sourceTool,
      occurredAt: i.occurredAt,
    })),
  } satisfies AssistantSnapshot["facts"];

  // ── signals + briefing ────────────────────────────────────────────────────
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const localHour = now.getHours();
  const dayOfWeek = now.getDay(); // 0 = Sunday

  const signals = computeSignals(facts, nowMinutes);
  const briefing = computeBriefing(facts, signals, localHour, dayOfWeek);

  return {
    generatedAt: now.toISOString(),
    user: {
      timezone: userTimezone,
      displayName,
    },
    facts,
    signals,
    briefing,
    degradedSections,
  };
}
