// Phone app use: opened/closed signals from iOS Shortcuts "App" automations
// (and the iPhone app's "Log app use" intent). Stored as events only, no
// table: phone.app_opened / phone.app_closed with meta { app, at }. Pure
// pairing into sessions lives in src/lib/app-usage.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  countEventsSince,
  findLatestEvent,
  listEventsByTool,
  listEventsOfTypeSince,
  recordEvent,
} from "@/lib/services/events";
import { listCalendarItems } from "@/lib/services/calendar";
import {
  PAUSE_PASS_MINUTES,
  appOpenReply,
  includesApp,
  opensByApp,
  phoneHeadline,
  phoneWeek,
  watchSettingsFromMeta,
  type AppOpenReply,
  type PhoneDayBar,
  type PhoneHeadline,
  type PhoneWatchSettings,
  DEFAULT_WATCHED_APPS,
} from "@/lib/phone-nudges";
import {
  appUseSessions,
  appUseTotals,
  phoneDaySummary,
  normalizeAppName,
  type AppUseAction,
  type AppUseSignal,
  type AppUseTotal,
  type PhoneDaySummary,
  type PhoneEntryLike,
} from "@/lib/app-usage";

export const PHONE_APP_OPENED_EVENT = "phone.app_opened";
export const PHONE_APP_CLOSED_EVENT = "phone.app_closed";

/** Generous: a busy hour of app switching is well under this. */
export const APP_USE_HOURLY_LIMIT = 400;

export type AppUseRecord = AppUseSignal & { receivedAt: Date };

export async function recordAppUse(
  userId: string,
  input: { app: string | null; action: AppUseAction; at?: Date },
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; reason: "rate_limited" }> {
  requireCan(userId, "phone", "write");
  const type = input.action === "opened" ? PHONE_APP_OPENED_EVENT : PHONE_APP_CLOSED_EVENT;
  const recent = await countEventsSince(userId, type, new Date(now.getTime() - 3_600_000));
  if (recent >= APP_USE_HOURLY_LIMIT) return { ok: false, reason: "rate_limited" };
  // A client clock far off (or a queued run hours later) shouldn't rewrite
  // history: trust the given time only within a day before now.
  const at =
    input.at && input.at.getTime() <= now.getTime() + 60_000 && now.getTime() - input.at.getTime() < 86_400_000
      ? input.at
      : now;
  await recordEvent({
    userId,
    tool: "phone",
    type,
    meta: { app: normalizeAppName(input.app), at: at.toISOString() },
  });
  return { ok: true };
}

/** Recent signals, newest first. Never throws (settings page + polling). */
export async function listRecentAppUse(userId: string, limit = 400): Promise<AppUseRecord[]> {
  requireCan(userId, "phone", "read");
  try {
    const events = await listEventsByTool(userId, ["phone"], { limit });
    const records: AppUseRecord[] = [];
    for (const event of events) {
      const action: AppUseAction | null =
        event.type === PHONE_APP_OPENED_EVENT ? "opened" : event.type === PHONE_APP_CLOSED_EVENT ? "closed" : null;
      if (!action) continue;
      const meta = (event.meta ?? {}) as { app?: unknown; at?: unknown };
      const at = typeof meta.at === "string" ? new Date(meta.at) : event.at;
      records.push({
        app: typeof meta.app === "string" ? meta.app : null,
        action,
        at: Number.isFinite(at.getTime()) ? at : event.at,
        receivedAt: event.at,
      });
    }
    return records;
  } catch (error) {
    console.error("listRecentAppUse failed", error);
    return [];
  }
}

export type AppUseSummary = {
  recent: { app: string | null; action: AppUseAction; at: string }[];
  today: AppUseTotal[];
  todayMinutes: number;
  lastReceivedAt: string | null;
};

/** What the Settings setup panel shows: the last few signals + today's totals. */
export async function summarizeAppUse(userId: string, now: Date = new Date()): Promise<AppUseSummary> {
  const records = await listRecentAppUse(userId);
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const sessions = appUseSessions(records, now);
  const today = appUseTotals(sessions, startOfDay, now);
  return {
    recent: records.slice(0, 8).map((r) => ({ app: r.app, action: r.action, at: r.at.toISOString() })),
    today,
    todayMinutes: today.reduce((sum, t) => sum + t.minutes, 0),
    lastReceivedAt: records[0]?.receivedAt.toISOString() ?? null,
  };
}

/**
 * A day's phone time and the part of it that fell inside tracked time, for
 * the Time page and the assistant snapshot. Null when no phone signal has
 * ever arrived (feature not set up), so callers can hide it. Never throws.
 */
export async function getPhoneDaySummary(
  userId: string,
  entries: PhoneEntryLike[],
  from: Date,
  to: Date,
  now: Date = new Date(),
): Promise<PhoneDaySummary | null> {
  const records = await listRecentAppUse(userId, 1000);
  if (records.length === 0) return null;
  return phoneDaySummary(appUseSessions(records, now), entries, from, to, now);
}

// ── Nudges: watched apps, the pause screen, the headline ───────────────────
// Settings and answers are events too (src/lib/phone-nudges.ts):
//   phone.watch_set       meta { nudge: string[], pause: string[] } (newest wins)
//   phone.pause_shown     meta { app }  (the app was told to show the pause)
//   phone.pause_answered  meta { app, choice: "open" | "skip" }

export const PHONE_WATCH_SET_EVENT = "phone.watch_set";
export const PHONE_PAUSE_SHOWN_EVENT = "phone.pause_shown";
export const PHONE_PAUSE_ANSWERED_EVENT = "phone.pause_answered";

/** Signals since a moment, oldest last (same shape as listRecentAppUse). Never throws. */
export async function listAppUseSince(userId: string, since: Date): Promise<AppUseRecord[]> {
  requireCan(userId, "phone", "read");
  try {
    const [opened, closed] = await Promise.all([
      listEventsOfTypeSince(userId, PHONE_APP_OPENED_EVENT, since, { limit: 4000 }),
      listEventsOfTypeSince(userId, PHONE_APP_CLOSED_EVENT, since, { limit: 4000 }),
    ]);
    return [...opened, ...closed]
      .map((event) => {
        const meta = (event.meta ?? {}) as { app?: unknown; at?: unknown };
        const at = typeof meta.at === "string" ? new Date(meta.at) : event.at;
        return {
          app: typeof meta.app === "string" ? meta.app : null,
          action: (event.type === PHONE_APP_OPENED_EVENT ? "opened" : "closed") as AppUseAction,
          at: Number.isFinite(at.getTime()) ? at : event.at,
          receivedAt: event.at,
        };
      })
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  } catch (error) {
    console.error("listAppUseSince failed", error);
    return [];
  }
}

export async function getPhoneWatchSettings(userId: string): Promise<PhoneWatchSettings> {
  requireCan(userId, "phone", "read");
  try {
    const event = await findLatestEvent(userId, PHONE_WATCH_SET_EVENT);
    return watchSettingsFromMeta(event?.meta ?? null);
  } catch (error) {
    console.error("getPhoneWatchSettings failed", error);
    return watchSettingsFromMeta(null);
  }
}

export async function setPhoneWatchSettings(userId: string, settings: PhoneWatchSettings): Promise<PhoneWatchSettings> {
  requireCan(userId, "phone", "write");
  const clean = watchSettingsFromMeta(settings);
  // `known`: the defaults this choice was made against (see watchSettingsFromMeta).
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_WATCH_SET_EVENT,
    meta: { ...clean, known: [...DEFAULT_WATCHED_APPS] },
  });
  return clean;
}

export async function recordPauseAnswer(
  userId: string,
  app: string,
  choice: "open" | "skip",
  extra: { taskId?: string } = {},
): Promise<void> {
  requireCan(userId, "phone", "write");
  const name = normalizeAppName(app);
  if (!name) return;
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_PAUSE_ANSWERED_EVENT,
    meta: { app: name, choice, ...(extra.taskId ? { taskId: extra.taskId } : {}) },
  });
}

function metaApp(meta: unknown): string | null {
  return meta && typeof meta === "object" && typeof (meta as { app?: unknown }).app === "string"
    ? ((meta as { app: string }).app)
    : null;
}

/** Times the pause showed today, and times "Don't open" was picked. Never throws. */
export async function countPausesSince(userId: string, since: Date): Promise<{ shown: number; skipped: number }> {
  requireCan(userId, "phone", "read");
  try {
    const [shown, answered] = await Promise.all([
      countEventsSince(userId, PHONE_PAUSE_SHOWN_EVENT, since),
      listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, since, { limit: 500 }),
    ]);
    const skipped = answered.filter(
      (event) => (event.meta as { choice?: unknown } | null)?.choice === "skip",
    ).length;
    return { shown, skipped };
  } catch (error) {
    console.error("countPausesSince failed", error);
    return { shown: 0, skipped: 0 };
  }
}

function plannedLabelAt(items: { title: string; startsAt: Date; endsAt: Date; allDay: boolean }[], at: Date) {
  const covering = items
    .filter((item) => !item.allDay && item.startsAt <= at && item.endsAt > at)
    .sort(
      (a, b) =>
        a.endsAt.getTime() - a.startsAt.getTime() - (b.endsAt.getTime() - b.startsAt.getTime()),
    );
  return covering[0]?.title.trim() || null;
}

/**
 * The answer to an "opened" signal from the iPhone app: pause or not, and the
 * notifications to schedule. Records phone.pause_shown when it says pause.
 * Never throws (the signal itself is already saved).
 */
export async function replyToAppOpen(
  userId: string,
  app: string,
  at: Date,
  now: Date = new Date(),
): Promise<AppOpenReply> {
  try {
    const settings = await getPhoneWatchSettings(userId);
    if (!includesApp(settings.nudge, app) && !includesApp(settings.pause, app)) {
      return { pause: false, nudges: [] };
    }
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const lastHour = new Date(now.getTime() - PAUSE_PASS_MINUTES * 60_000);
    const [records, passes, items] = await Promise.all([
      listAppUseSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000)),
      listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, lastHour, { limit: 50 }),
      listCalendarItems(userId, { from: at, to: new Date(at.getTime() + 60 * 60_000) }).catch(() => []),
    ]);
    // Today's minutes on this app before this session began.
    const sessions = appUseSessions(records, at);
    const appMinutesToday =
      appUseTotals(sessions, todayStart, at).find((t) => t.app.toLowerCase() === app.toLowerCase())?.minutes ?? 0;
    const pass = passes.find(
      (event) =>
        (event.meta as { choice?: unknown } | null)?.choice === "open" &&
        metaApp(event.meta)?.toLowerCase() === app.toLowerCase(),
    );
    const reply = appOpenReply({
      app,
      settings,
      at,
      now,
      lastPassAt: pass?.at ?? null,
      appMinutesToday,
      plannedAt: (moment) => plannedLabelAt(items, moment),
    });
    if (reply.pause) {
      await recordEvent({ userId, tool: "phone", type: PHONE_PAUSE_SHOWN_EVENT, meta: { app } });
    }
    return reply;
  } catch (error) {
    console.error("replyToAppOpen failed", error);
    return { pause: false, nudges: [] };
  }
}

export type PhoneNudgeView = {
  headline: PhoneHeadline | null;
  week: PhoneDayBar[];
  settings: PhoneWatchSettings;
  /** Apps seen in the last week, for the watch toggles. */
  seenApps: string[];
  /** Times each app was opened today, most first. */
  opensToday: { app: string; count: number }[];
  /**
   * Today's minutes from sessions with no "closed" signal (ended by the next
   * open or the 2-hour cap). High = closes aren't arriving and totals run long.
   */
  noCloseMinutesToday: number;
};

/** Today's headline, the 7-day bars and the settings. Never throws; null when app use was never set up. */
export async function getPhoneNudgeView(userId: string, now: Date = new Date()): Promise<PhoneNudgeView | null> {
  requireCan(userId, "phone", "read");
  try {
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const since = new Date(todayStart);
    since.setDate(since.getDate() - 8);
    const [records, settings, pauses] = await Promise.all([
      listAppUseSince(userId, since),
      getPhoneWatchSettings(userId),
      countPausesSince(userId, todayStart),
    ]);
    if (records.length === 0) return null;
    const sessions = appUseSessions(records, now);
    const firstSignalAt = records[records.length - 1]?.at ?? null;
    const seen = new Map<string, string>();
    for (const s of sessions) if (!seen.has(s.app.toLowerCase())) seen.set(s.app.toLowerCase(), s.app);
    return {
      headline: phoneHeadline({
        sessions,
        todayStart,
        now,
        firstSignalAt,
        pausesShown: pauses.shown,
        pausesSkipped: pauses.skipped,
      }),
      week: phoneWeek(sessions, todayStart, now),
      noCloseMinutesToday: appUseTotals(
        sessions.filter((session) => session.inferredEnd),
        todayStart,
        now,
      ).reduce((sum, total) => sum + total.minutes, 0),
      opensToday: [...opensByApp(sessions, todayStart, now).entries()]
        .map(([key, count]) => ({ app: seen.get(key) ?? key, count }))
        .sort((a, b) => b.count - a.count),
      settings,
      seenApps: [...seen.values()],
    };
  } catch (error) {
    console.error("getPhoneNudgeView failed", error);
    return null;
  }
}

/** Times "Open anyway" was picked since a moment, for any app. Never throws. */
export async function countPauseOpensSince(userId: string, since: Date): Promise<number> {
  requireCan(userId, "phone", "read");
  try {
    const answered = await listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, since, { limit: 500 });
    return answered.filter((event) => (event.meta as { choice?: unknown } | null)?.choice === "open").length;
  } catch (error) {
    console.error("countPauseOpensSince failed", error);
    return 0;
  }
}
