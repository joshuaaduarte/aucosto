// The daily numbers behind a trial (rules: src/lib/trials.ts). Composes
// services only; never throws.

import "server-only";
import { appUseTotals, phoneDayStart } from "@/lib/app-usage";
import { loadHealthHistory } from "@/lib/health-history";
import { dayKeyDate, localDayKey, nightMinutes } from "@/lib/health-trends";
import { listPhoneSessionsSince } from "@/lib/services/phone";
import { listRestDays } from "@/lib/services/streaks";
import { listEntriesBetween } from "@/lib/services/time";
import { TRIAL_DAYS, TRIAL_LOOKBACK_DAYS, compareTrial, type Trial, type TrialResult } from "@/lib/trials";

async function dailyValues(userId: string, trial: Trial, now: Date): Promise<Map<string, number>> {
  const from = dayKeyDate(trial.startOn, -TRIAL_LOOKBACK_DAYS, 0);
  const end = dayKeyDate(trial.startOn, TRIAL_DAYS, 0);
  const to = now < end ? now : end;
  if (trial.measure === "sleep" || trial.measure === "steps") {
    const history = await loadHealthHistory(userId, 90, now);
    if (trial.measure === "sleep") return new Map(history.nights.map((night) => [night.date, nightMinutes(night)]));
    return new Map([...history.days].flatMap(([key, day]) => (typeof day.steps === "number" ? [[key, day.steps]] : [])));
  }
  const values = new Map<string, number>();
  if (trial.measure === "phone") {
    // The phone's day runs 4 AM to 4 AM. No session at all = nothing arrived.
    const sessions = await listPhoneSessionsSince(userId, phoneDayStart(from), now);
    const days = new Set(sessions.map((session) => localDayKey(phoneDayStart(session.start))));
    for (const key of days) {
      const start = dayKeyDate(key, 0, 4);
      const minutes = appUseTotals(sessions, start, dayKeyDate(key, 1, 4)).reduce((sum, app) => sum + app.minutes, 0);
      values.set(key, minutes);
    }
    return values;
  }
  // A day with anything tracked counts, even at 0 for the project.
  for (const entry of await listEntriesBetween(userId, { from, to })) {
    const key = localDayKey(entry.startedAt);
    const counts = trial.projectId ? entry.projectId === trial.projectId : entry.projectId !== null;
    const minutes = counts ? ((entry.endedAt ?? now).getTime() - entry.startedAt.getTime()) / 60_000 : 0;
    values.set(key, (values.get(key) ?? 0) + minutes);
  }
  return values;
}

export async function loadTrialResult(userId: string, trial: Trial, now: Date): Promise<TrialResult | null> {
  try {
    const [values, daysOff] = await Promise.all([
      dailyValues(userId, trial, now),
      listRestDays(userId, dayKeyDate(trial.startOn, -TRIAL_LOOKBACK_DAYS, 0)),
    ]);
    return compareTrial({ trial, values, daysOff, today: localDayKey(now) });
  } catch (error) {
    console.error("[trials] result failed", error);
    return null;
  }
}
