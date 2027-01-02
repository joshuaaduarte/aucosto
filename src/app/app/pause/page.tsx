// The pause before a watched app opens (the one sec approach). The iPhone app
// lands here when a Shortcuts "Instagram is opened" automation runs and the
// server says pause (src/lib/phone-nudges.ts).
//
// It takes the whole screen: Mini Josh in a ring that fills with the wait, one
// plain fact, "Don't open" as the big button, and one task that's been waiting.
// Opening takes a pick of 5, 10 or 15 minutes (src/lib/pause-screen.ts).
// No guilt copy (see phone-nudges.ts for why).
//
// A locked app (src/lib/app-lock.ts) gets the locked screen instead: the
// tasks that unlock it, the ring filling as they close, and no "Open" button.

import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { appLink, fmtMinutes, isChosenWatchApp, pauseWaitSeconds, pickPutOffTask } from "@/lib/phone-nudges";
import { isLateNight, lastPickLine, pauseTallyLine } from "@/lib/pause-screen";
import { restPickForDay } from "@/lib/low-day";
import { getLowDay, listRestDays } from "@/lib/services/streaks";
import { streakDayKey } from "@/lib/app-streak";
import { appUseTotals, normalizeAppName, phoneDayStart } from "@/lib/app-usage";
import { localDayKey } from "@/lib/do-dates";
import { lockHeadline, lockHint } from "@/lib/app-lock";
import { getAppLock, getPauseDay, listPhoneSessionsSince } from "@/lib/services/phone";
import { listDoItems } from "@/lib/services/do";
import { loadDoableTest } from "@/lib/right-now";
import { loadWorkTaskTest } from "@/lib/services/work-hours";
import { requireViewerContext } from "@/lib/viewer-context";
import { LockScreen } from "./lock-screen";
import { PauseArrived } from "./pause-arrived";
import { PauseChoice } from "./pause-choice";
import { MiniJoshFace, MiniJoshFaceFallback, MiniJoshLine, startMiniJosh } from "./mini-josh-state";
import { FaceRing, PauseFrame } from "./pause-frame";
import { Quote } from "@/components/ui";
import { loadPhonePlan } from "@/lib/if-then-data";
import { ownLineForPause } from "@/lib/own-lines";
import { listRecentInsights } from "@/lib/services/captured-insights";
import { offersForPause } from "@/lib/better-picks";
import { listPicks } from "@/lib/services/better-picks";
import { quoteForPause } from "@/lib/action-quotes";

export const dynamic = "force-dynamic";

export default async function PausePage({ searchParams }: { searchParams: Promise<{ app?: string; t?: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const params = await searchParams;
  const app = normalizeAppName(params.app) ?? "this app";
  // Each pause starts fresh: the last one may have ended on its closing screen.
  const pauseId = `${app}-${params.t ?? ""}`;
  const userId = context.effectiveUserId;
  const now = new Date();
  // Past midnight is still last night: the count starts over at 4 AM.
  const todayStart = phoneDayStart(now);

  const [lock, sessions, day, tasks, isWorkTask, doable, lowDay, restDays, phonePlan, insights, picks] = await Promise.all([
    getAppLock(userId, now, app),
    listPhoneSessionsSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000), now),
    getPauseDay(userId, todayStart, app),
    listDoItems(userId).catch(() => []),
    loadWorkTaskTest(userId),
    loadDoableTest(userId, now),
    getLowDay(userId, streakDayKey(now), now).catch(() => null),
    listRestDays(userId, todayStart),
    loadPhonePlan(userId, now),
    listRecentInsights(userId, { limit: 300 }),
    listPicks(userId),
  ]);
  // After the reads above, not beside them: his loader asks most tools, and the
  // pause would wait in line behind it for a database connection.
  const miniLoad = startMiniJosh({
    userId,
    financeUserId: context.financeUserId,
    financeVisible: context.financeVisible,
  });
  const face = (focus = false) => (
    <Suspense fallback={<MiniJoshFaceFallback />}>
      <MiniJoshFace load={miniLoad} focus={focus} />
    </Suspense>
  );
  const pauseKey = streakDayKey(todayStart);
  const late = isLateNight(now);
  // Something worth the time instead (src/lib/better-picks.ts). Never past bedtime.
  const offers = late ? [] : offersForPause({ picks, dayKey: pauseKey, pausesToday: day.answered });
  const lowDayOn = Boolean(lowDay?.state.on);
  // Every other pause is one of your own lines (src/lib/own-lines.ts), except on a low day.
  const ownLine = lowDayOn ? null : ownLineForPause({ lines: insights, dayKey: pauseKey, pausesToday: day.answered });
  // Your own plan for this moment beats anyone else's words (src/lib/if-then.ts).
  // Otherwise a new line each time today; kinder ones on a low day (src/lib/action-quotes.ts).
  const quote = phonePlan ? (
    <p className="text-[1rem] leading-snug [overflow-wrap:anywhere]" style={{ color: "var(--text)" }} data-testid="pause-if-then">
      <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        You wrote, for this moment
      </span>
      I&apos;ll {phonePlan.then}
    </p>
  ) : ownLine ? (
    <p className="text-[1rem] leading-snug [overflow-wrap:anywhere]" style={{ color: "var(--text)" }} data-testid="pause-own-line">
      {ownLine.text}
      <span className="mt-1 block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        You saved this, {new Date(ownLine.occurredAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
      </span>
    </p>
  ) : (
    <Quote
      quote={quoteForPause({ dayKey: pauseKey, pausesToday: day.answered, lowDay: lowDayOn })}
      align="center"
      testId="pause-quote"
    />
  );
  // Only a task that can be done here and now (src/lib/task-moment.ts). A used-up
  // lock still offers one when nothing fits, since a task is the way to earn more.
  const putOff = (from: typeof tasks) => pickPutOffTask(from, localDayKey(now), now, { isWorkTask });
  const waitingTask = putOff(tasks.filter(doable)) ?? (lock.status === "spent" ? putOff(tasks) : null);

  if (lock.status !== "off" && lock.status !== "no_tasks") {
    // Used up: any task earns more, so offer the one that has waited longest.
    const shown =
      lock.status === "tasks"
        ? lock.tasks.map(({ id, title, done }) => ({ id, title, done }))
        : lock.status === "spent" && waitingTask
          ? [{ id: waitingTask.id, title: waitingTask.title, done: false }]
          : [];
    const closed = lock.tasks.filter((task) => task.done).length;
    const progress = lock.status === "tasks" ? closed / Math.max(1, lock.needed) : lock.locked ? 0 : 1;
    return (
      <PauseFrame>
        <PauseArrived key={`arrived-${pauseId}`} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-6">
          <FaceRing
            progress={progress}
            tone="done"
            small={shown.length > 1}
            label={lock.status === "tasks" ? `${closed} of ${lock.needed} closed` : lock.locked ? "Locked" : "Unlocked"}
          >
            {face(lock.status === "focus")}
          </FaceRing>
          <div>
            <p role="heading" aria-level={1} className="text-[1.875rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }} data-testid="lock-headline">
              {lock.emergencyUntil
                ? `${app} is open until ${lock.emergencyUntil.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
                : lockHeadline(lock, app)}
            </p>
            {lock.emergencyUntil ? null : (
              <p className="mt-2 text-[0.9375rem]" style={{ color: "var(--text-muted)" }}>
                {lockHint(lock, now)}
              </p>
            )}
          </div>
          {quote}
        </div>
        <LockScreen key={pauseId} app={app} link={appLink(app)} locked={lock.locked} focus={lock.status === "focus"} tasks={shown} offers={lock.locked && lock.status !== "focus" ? offers : []} />
      </PauseFrame>
    );
  }

  const key = app.toLowerCase();
  const minutes = appUseTotals(sessions, todayStart, now).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
  // Bed after 9 PM and rest on a day off: no task then, unless one is due.
  const due = tasks.find((item) => item.id === waitingTask?.id)?.dueOn === localDayKey(now);
  const task = late || (restDays.has(streakDayKey(todayStart)) && !due) ? null : waitingTask;
  // Never offer the app being paused as the rest ("One YouTube video" on YouTube's pause).
  const restPick =
    lowDay && !late
      ? restPickForDay(
          lowDay.restMenu.filter((item) => !item.toLowerCase().includes(key)),
          streakDayKey(now),
        )
      : null;
  const facts = [
    lastPickLine({ pick: day.lastPick, app, sessions, now }) ?? pauseTallyLine(day),
    late ? `It's ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : null,
  ].filter((fact): fact is string => fact !== null);

  return (
    <PauseFrame>
      <PauseArrived key={`arrived-${pauseId}`} />
      <PauseChoice
        key={pauseId}
        app={app}
        link={appLink(app)}
        headline={minutes > 0 ? `${fmtMinutes(minutes)} on ${app} today` : `First ${app} of the day`}
        facts={facts}
        mini={
          <Suspense fallback={null}>
            <MiniJoshLine load={miniLoad} />
          </Suspense>
        }
        face={face()}
        quote={quote}
        restPick={offers.length > 0 ? null : restPick}
        offers={offers}
        task={task}
        late={late}
        waitSeconds={pauseWaitSeconds(day.opened)}
        opened={day.opened}
        turnedBack={day.turnedBack}
        chosenWatch={isChosenWatchApp(app)}
      />
    </PauseFrame>
  );
}
