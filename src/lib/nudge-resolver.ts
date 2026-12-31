// Decides what (if anything) each push nudge should say for a given user.
//
// A cross-tool orchestrator: it composes service functions only — reflect,
// rhythms, habits and the day plan — and never touches prisma directly. It is
// deliberately separate from the cron route so the decision can be tested
// against a throwaway user without fanning out real pushes to real devices.

import "server-only";
import { dayKey, isRatedReflection } from "@/lib/reflect";
import { startOfDay } from "@/lib/day-plan";
import {
  buildConfirmNudge,
  buildPlanNudge,
  type NudgeBlock,
  type NudgeSlot,
} from "@/lib/nudge-timing";
import { getReflection } from "@/lib/services/reflect";
import { builtSummary } from "@/lib/day-builder";
import { loadDayOffer } from "@/lib/day-builder-data";
import { isPlannableBlock } from "@/lib/plan-baseline";
import { listCalendarItems } from "@/lib/services/calendar";
import { buildCheckInNudge, untrackedMinutes } from "@/lib/confirm-events";
import { loadPendingConfirmations } from "@/lib/event-confirmations";
import { getRunningEntry, listEntriesBetween } from "@/lib/services/time";
import { getTodayWakeStatus } from "@/lib/services/rhythms";
import { listPlannedBlocks } from "@/lib/services/day-plan";
import { listHabits } from "@/lib/services/habits";
import { listRestDays } from "@/lib/services/streaks";
import type { PushPayload } from "@/lib/services/push";
import { TIMER_OVERRUN_CATEGORY } from "@/lib/timer-overrun";
import { loadPeopleReminders } from "@/lib/services/rolodex-reminders";
import { peopleNudgeLine } from "@/lib/rolodex-reminders";
import { quietDayNudge } from "@/lib/quiet-day";
import { getQuietDay } from "@/lib/services/quiet-day";
import { recapNudgeLine } from "@/lib/day-recap";

/** iPhone notification category: buttons "Yes, log them" / "Not today". */
export const CONFIRM_EVENTS_CATEGORY = "CONFIRM_EVENTS";
/** iPhone notification category: "Use my usual day" / "Plan it". */
export const PLAN_TOMORROW_CATEGORY = "PLAN_TOMORROW";

function timeLabel(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** At most one habit, chosen from the ones the owner explicitly set a
 *  reminder time on — their own configuration is a better signal than any
 *  ranking we'd invent, and capping at one keeps the daily volume at two. */
export async function pickHabitCue(userId: string): Promise<NudgeBlock | null> {
  try {
    const habits = await listHabits(userId);
    const candidate = habits
      .filter((habit) => habit.dueToday && !habit.completedToday && habit.reminderTime)
      .sort((a, b) => (a.reminderTime ?? "").localeCompare(b.reminderTime ?? ""))[0];
    if (!candidate) return null;
    return { title: candidate.title, timeLabel: candidate.reminderTime ?? "" };
  } catch (error) {
    console.error("[nudges] habit cue failed", { userId }, error);
    return null;
  }
}

/**
 * Daytime time check-in (TagTime-style sampling, but about real events):
 * ended calendar events to confirm and long untracked stretches since the
 * day started (wake time, else 9:00). Silent when there's nothing to ask.
 */
async function resolveCheckIn(userId: string, now: Date): Promise<PushPayload | null> {
  const dayStart = startOfDay(now);
  const [wake, pending, entries, running] = await Promise.all([
    getTodayWakeStatus(userId).catch(() => null),
    loadPendingConfirmations(userId, now, { since: dayStart }),
    listEntriesBetween(userId, { from: dayStart, to: now }).catch(() => []),
    getRunningEntry(userId).catch(() => null),
  ]);
  const from = new Date(dayStart);
  const [wakeHour, wakeMinute] = (wake?.wakeTime ?? "").split(":").map(Number);
  if (Number.isFinite(wakeHour) && Number.isFinite(wakeMinute)) {
    from.setHours(wakeHour!, wakeMinute!, 0, 0);
  } else {
    from.setHours(9, 0, 0, 0);
  }
  const longTimer = running
    ? {
        label: running.label,
        hours: Math.floor((now.getTime() - running.startedAt.getTime()) / 3_600_000),
      }
    : null;
  const nudge = buildCheckInNudge({
    pending: pending.length,
    untracked: untrackedMinutes({ entries, from, now }),
    sinceLabel: timeLabel(from),
    longTimer,
  });
  if (!nudge) return null;
  // iPhone app buttons: answer right from the notification.
  if (running && longTimer && longTimer.hours >= 4) {
    return { ...nudge, category: TIMER_OVERRUN_CATEGORY, data: { entryId: running.id } };
  }
  if (pending.length > 0) {
    return {
      ...nudge,
      category: CONFIRM_EVENTS_CATEGORY,
      data: { ids: pending.slice(0, 20).map((row) => row.id).join(",") },
    };
  }
  return nudge;
}

/** The payload for one user's nudge, or null when there's nothing worth
 *  saying — a fully-handled day sends nothing at all. */
export async function resolveNudge(
  userId: string,
  slot: NudgeSlot,
  now: Date,
): Promise<PushPayload | null> {
  // Days off (a trip, or marked as rest) stay quiet: birthdays and
  // follow-ups still come through, and the last evening asks about tomorrow.
  const restDays = await listRestDays(userId, startOfDay(now));
  if (restDays.has(dayKey(now))) {
    if (slot === "morning") {
      const line = peopleNudgeLine(await loadPeopleReminders(userId, now).catch(() => []));
      return line ? { title: "People today", body: line, url: "/app" } : null;
    }
    if (slot !== "evening" || restDays.has(dayKey(startOfDay(now, 1)))) return null;
  }

  if (slot === "morning") {
    const [wake, blocks, habitCue, people] = await Promise.all([
      getTodayWakeStatus(userId),
      listPlannedBlocks(userId, startOfDay(now)),
      pickHabitCue(userId),
      loadPeopleReminders(userId, now).catch(() => []),
    ]);

    const confirm = buildConfirmNudge({
      wakeCaptured: wake.captured,
      blocks: blocks
        .slice()
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .map((block) => ({
          title: block.title,
          timeLabel: timeLabel(block.startsAt),
        })),
      habitCue,
    });
    // Birthdays (today, tomorrow, a week out) and follow-ups due today ride
    // inside the morning nudge rather than becoming another notification.
    const peopleLine = peopleNudgeLine(people);
    if (!peopleLine) return confirm;
    if (!confirm) return { title: "People today", body: peopleLine, url: "/app" };
    return { ...confirm, body: `${confirm.body} ${peopleLine}` };
  }

  if (slot === "midday" || slot === "afternoon") {
    // A quiet day (no plan, nothing logged but the phone's trips) gets one
    // kind push at midday pointing at the drafted day, and nothing after:
    // the card on Today keeps the offer without piling on.
    const quiet = await getQuietDay(userId, now);
    if (quiet?.state === "draft") {
      return slot === "midday" ? quietDayNudge(quiet.rows.length) : null;
    }
    return resolveCheckIn(userId, now);
  }

  const tomorrowStart = startOfDay(now, 1);
  const [reflection, tomorrow, recapLine, offer] = await Promise.all([
    getReflection(userId, dayKey(now)),
    // Blocks from any screen count as a plan, mirrored calendars don't.
    listCalendarItems(userId, { from: tomorrowStart, to: startOfDay(now, 2) }).then((items) =>
      items.filter(
        (item) =>
          item.status !== "cancelled" && isPlannableBlock(item) && item.sourceTool !== "feed" && item.sourceTool !== "phone",
      ),
    ),
    recapNudgeLine(userId, now),
    loadDayOffer(userId, tomorrowStart, now),
  ]);

  const plan = buildPlanNudge({
    reflected: isRatedReflection(reflection),
    plannedTomorrow: tomorrow.length,
    draft: offer ? builtSummary(offer.rows.filter((row) => row.picked)) : null,
  });
  // Stops to check ride inside the evening nudge (volume cap), or go alone.
  if (recapLine) {
    if (!plan) return { title: "Your day is ready", body: recapLine, url: "/app/day" };
    plan.body = `${plan.body} ${recapLine}`;
  }
  // iPhone app: "Use my usual day" plans tomorrow right from the notification.
  return plan && tomorrow.length === 0 ? { ...plan, category: PLAN_TOMORROW_CATEGORY } : plan;
}
