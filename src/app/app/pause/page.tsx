// The pause before a watched app opens (the one sec approach). The iPhone app
// lands here when a Shortcuts "Instagram is opened" automation runs and the
// server says pause (src/lib/phone-nudges.ts).
//
// One plain fact, one task that's been waiting with a "Do 5 min instead"
// button, and "Open anyway" after a wait that grows with each open today.
// No guilt copy (see phone-nudges.ts for why).
//
// A locked app (src/lib/app-lock.ts) gets the locked screen instead: the
// tasks that unlock it, and no "Open" button.
//
// Both lead with Mini Josh: the mood today's phone time has put him in and how
// many more minutes until he drops a step (streamed, never holds the pause).

import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { appLink, fmtMinutes, isChosenWatchApp, pauseWaitSeconds, pickPutOffTask } from "@/lib/phone-nudges";
import { restPickForDay } from "@/lib/low-day";
import { getLowDay } from "@/lib/services/streaks";
import { streakDayKey } from "@/lib/app-streak";
import { appUseTotals, normalizeAppName } from "@/lib/app-usage";
import { localDayKey } from "@/lib/do-dates";
import { lockHeadline, lockHint } from "@/lib/app-lock";
import { countPauseAnswersSince, countPauseOpensSince, getAppLock, listPhoneSessionsSince } from "@/lib/services/phone";
import { listDoItems } from "@/lib/services/do";
import { loadWorkTaskTest } from "@/lib/services/work-hours";
import { requireViewerContext } from "@/lib/viewer-context";
import { LockScreen } from "./lock-screen";
import { PauseChoice } from "./pause-choice";
import { MiniJoshState, MiniJoshStateFallback } from "./mini-josh-state";
import { Quote } from "@/components/ui";
import { quoteForPause } from "@/lib/action-quotes";

export const dynamic = "force-dynamic";

export default async function PausePage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const app = normalizeAppName((await searchParams).app) ?? "this app";
  const userId = context.effectiveUserId;
  const mini = (side = false) => (
    <Suspense fallback={<MiniJoshStateFallback side={side} />}>
      <MiniJoshState
        side={side}
        ctx={{ userId, financeUserId: context.financeUserId, financeVisible: context.financeVisible }}
      />
    </Suspense>
  );
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const [lock, records, opensToday, tasks, isWorkTask, lowDay, answeredToday] = await Promise.all([
    getAppLock(userId, now, app),
    listPhoneSessionsSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000), now),
    countPauseOpensSince(userId, todayStart),
    listDoItems(userId).catch(() => []),
    loadWorkTaskTest(userId),
    getLowDay(userId, streakDayKey(now), now).catch(() => null),
    countPauseAnswersSince(userId, todayStart),
  ]);
  // Never offer the app being paused as the rest ("One YouTube video" on YouTube's pause).
  const restPick = lowDay
    ? restPickForDay(
        lowDay.restMenu.filter((item) => !item.toLowerCase().includes(app.toLowerCase())),
        streakDayKey(now),
      )
    : null;
  const key = app.toLowerCase();
  const minutes =
    appUseTotals(records, todayStart, now).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
  // Work tasks wait for working hours (rules in src/lib/work-tasks.ts).
  const task = pickPutOffTask(tasks, localDayKey(now), now, { isWorkTask });
  // A new line each time today; kinder ones on a low day (src/lib/action-quotes.ts).
  const quote = quoteForPause({ dayKey: streakDayKey(now), pausesToday: answeredToday, lowDay: Boolean(lowDay?.state.on) });

  if (lock.status !== "off" && lock.status !== "no_tasks") {
    // Used up: any task earns more, so offer the one that has waited longest.
    const shown =
      lock.status === "tasks"
        ? lock.tasks.map(({ id, title, done }) => ({ id, title, done }))
        : lock.status === "spent" && task
          ? [{ id: task.id, title: task.title, done: false }]
          : [];
    return (
      <div
        className={`mx-auto flex min-h-[70vh] max-w-md flex-col px-2 text-center ${shown.length > 0 ? "justify-start gap-5 py-2" : "justify-center gap-7 py-10"}`}
      >
        {mini(shown.length > 0)}
        <div>
          <p className="text-[2rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }} data-testid="lock-headline">
            {lock.emergencyUntil
              ? `${app} is open until ${lock.emergencyUntil.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
              : lockHeadline(lock, app)}
          </p>
          {lock.emergencyUntil ? null : (
            <p className="mt-2 text-[0.9375rem]" style={{ color: "var(--text-muted)" }}>
              {lockHint(lock)}
            </p>
          )}
        </div>
        <Quote quote={quote} align="center" className="-mt-2" testId="lock-quote" />
        <LockScreen app={app} link={appLink(app)} locked={lock.locked} focus={lock.status === "focus"} tasks={shown} />
      </div>
    );
  }

  return (
    <div
      className={`mx-auto flex min-h-[70vh] max-w-md flex-col px-2 text-center ${task ? "justify-start gap-5 py-2" : "justify-center gap-7 py-10"}`}
    >
      {mini(Boolean(task))}
      <p className="text-[2rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }} data-testid="pause-fact">
        {minutes > 0 ? `${fmtMinutes(minutes)} on ${app} today` : `First ${app} of the day`}
      </p>
      <Quote quote={quote} align="center" className="-mt-3" testId="pause-quote" />
      {restPick ? (
        <p className="-mt-3 text-[0.875rem]" style={{ color: "var(--text-muted)" }} data-testid="pause-rest">
          Want rest instead? {restPick}.
        </p>
      ) : null}
      <PauseChoice
        app={app}
        link={appLink(app)}
        task={task}
        waitSeconds={pauseWaitSeconds(opensToday)}
        chosenWatch={isChosenWatchApp(app)}
      />
    </div>
  );
}
