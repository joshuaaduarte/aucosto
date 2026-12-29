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
import { loadAppLock } from "@/lib/services/app-lock";
import type { AppLockState } from "@/lib/app-lock";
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
  LOCKABLE_APPS,
} from "@/lib/phone-nudges";
import { PENDING_PAUSE_MS, pendingPause } from "@/lib/pause-handoff";
import { pauseDay, pickedMinutes, type PauseDay } from "@/lib/pause-screen";
import {
  appUseSessions,
  appUseTotals,
  macSessionsFromBatches,
  mergeMacSessions,
  type AppUseSession,
  type MacScreenTimeBatch,
  phoneDayStart,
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
/** One Mac sync: meta { from, through, apps, sessions: [{ app, start, end }] } (ISO strings). */
export const PHONE_SCREEN_TIME_SYNCED_EVENT = "phone.screen_time_synced";
/** Sessions per sync request; the Mac job splits a big backfill. */
export const SCREEN_TIME_BATCH_MAX = 1000;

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

/** Whether the phone has ever sent an app signal (the feature is set up). Never throws. */
export async function hasPhoneSignals(userId: string): Promise<boolean> {
  requireCan(userId, "phone", "read");
  try {
    return (await findLatestEvent(userId, PHONE_APP_OPENED_EVENT)) !== null;
  } catch (error) {
    console.error("hasPhoneSignals failed", error);
    return false;
  }
}

export type AppUseSummary = {
  recent: { app: string | null; action: AppUseAction; at: string }[];
  today: AppUseTotal[];
  todayMinutes: number;
  lastReceivedAt: string | null;
};

/** What the setup panel (Time → Phone) shows: the last few signals + today's totals. */
export async function summarizeAppUse(userId: string, now: Date = new Date()): Promise<AppUseSummary> {
  const records = await listRecentAppUse(userId);
  const sessions = appUseSessions(records, now);
  const today = appUseTotals(sessions, phoneDayStart(now), now);
  return {
    recent: records.slice(0, 8).map((r) => ({ app: r.app, action: r.action, at: r.at.toISOString() })),
    today,
    todayMinutes: today.reduce((sum, t) => sum + t.minutes, 0),
    lastReceivedAt: records[0]?.receivedAt.toISOString() ?? null,
  };
}

/**
 * Today's phone time (from 4 AM, phoneDayStart) and the part of it that fell inside tracked time, for
 * the Time page and the assistant snapshot. Null when no phone signal has
 * ever arrived (feature not set up), so callers can hide it. Never throws.
 */
export async function getPhoneDaySummary(
  userId: string,
  entries: PhoneEntryLike[],
  now: Date = new Date(),
): Promise<PhoneDaySummary | null> {
  const from = phoneDayStart(now);
  const sessions = await listPhoneSessionsSince(userId, new Date(from.getTime() - 3 * 3_600_000), now);
  if (sessions.length === 0) {
    if (!(await hasPhoneSignals(userId))) return null;
  }
  return phoneDaySummary(sessions, entries, from, now, now);
}

// ── Nudges: watched apps, the pause screen, the headline ───────────────────
// Settings and answers are events too (src/lib/phone-nudges.ts):
//   phone.watch_set       meta { nudge: string[], pause: string[], lock: string[] } (newest wins)
//   phone.pause_shown     meta { app, locked? }  (told to show the pause, or the locked screen)
//   phone.pause_answered  meta { app, choice: "open" | "skip", chosen? }
//                         (chosen: "I picked a video": a deliberate watch, so
//                         it never makes the next wait longer)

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
  extra: { taskId?: string; pickId?: string; chosen?: boolean; minutes?: number } = {},
): Promise<void> {
  requireCan(userId, "phone", "write");
  const name = normalizeAppName(app);
  if (!name) return;
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_PAUSE_ANSWERED_EVENT,
    meta: {
      app: name,
      choice,
      ...(extra.taskId ? { taskId: extra.taskId } : {}),
      ...(extra.pickId ? { pickId: extra.pickId } : {}),
      ...(extra.chosen ? { chosen: true } : {}),
      ...(extra.minutes ? { minutes: extra.minutes } : {}),
    },
  });
}

function metaApp(meta: unknown): string | null {
  return meta && typeof meta === "object" && typeof (meta as { app?: unknown }).app === "string"
    ? ((meta as { app: string }).app)
    : null;
}

/**
 * Times the pause showed today, and times "Don't open" was picked. The locked
 * screen is not a choice, so it is left out. Never throws.
 */
export async function countPausesSince(userId: string, since: Date): Promise<{ shown: number; skipped: number }> {
  requireCan(userId, "phone", "read");
  try {
    const [shown, answered] = await Promise.all([
      listEventsOfTypeSince(userId, PHONE_PAUSE_SHOWN_EVENT, since, { limit: 500 }),
      listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, since, { limit: 500 }),
    ]);
    const skipped = answered.filter(
      (event) => (event.meta as { choice?: unknown } | null)?.choice === "skip",
    ).length;
    return {
      shown: shown.filter((event) => (event.meta as { locked?: unknown } | null)?.locked !== true).length,
      skipped,
    };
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
    const lockable = includesApp(settings.lock, app);
    if (!includesApp(settings.nudge, app) && !includesApp(settings.pause, app) && !lockable) {
      return { pause: false, nudges: [] };
    }
    const todayStart = phoneDayStart(now);
    const lastHour = new Date(now.getTime() - PAUSE_PASS_MINUTES * 60_000);
    const [sessions, passes, items] = await Promise.all([
      listPhoneSessionsSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000), at),
      listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, lastHour, { limit: 50 }),
      listCalendarItems(userId, { from: at, to: new Date(at.getTime() + 60 * 60_000) }).catch(() => []),
    ]);
    // Today's minutes on this app before this session began.
    const appMinutesToday =
      appUseTotals(sessions, todayStart, at).find((t) => t.app.toLowerCase() === app.toLowerCase())?.minutes ?? 0;
    const pass = passes.find(
      (event) =>
        (event.meta as { choice?: unknown } | null)?.choice === "open" &&
        metaApp(event.meta)?.toLowerCase() === app.toLowerCase(),
    );
    const lock = lockable ? await loadAppLock(userId, { app, settings, sessions, now }) : null;
    const reply = appOpenReply({
      app,
      lock,
      settings,
      at,
      now,
      lastPassAt: pass?.at ?? null,
      passMinutes: pickedMinutes(pass?.meta),
      appMinutesToday,
      plannedAt: (moment) => plannedLabelAt(items, moment),
    });
    if (reply.pause) {
      await recordEvent({ userId, tool: "phone", type: PHONE_PAUSE_SHOWN_EVENT, meta: { app, ...(lock?.locked ? { locked: true } : {}) } });
    }
    return reply;
  } catch (error) {
    console.error("replyToAppOpen failed", error);
    return { pause: false, nudges: [] };
  }
}

/** A pause that was called for and hasn't been answered (src/lib/pause-handoff.ts). Never throws. */
export async function getPendingPause(userId: string, now: Date = new Date()): Promise<{ app: string; ageMs: number } | null> {
  requireCan(userId, "phone", "read");
  try {
    const since = new Date(now.getTime() - PENDING_PAUSE_MS);
    const [shown, answered] = await Promise.all([
      listEventsOfTypeSince(userId, PHONE_PAUSE_SHOWN_EVENT, since, { limit: 20 }),
      listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, since, { limit: 20 }),
    ]);
    const signals = (events: typeof shown) => events.map((event) => ({ at: event.at, app: metaApp(event.meta) }));
    return pendingPause(signals(shown), signals(answered), now);
  } catch (error) {
    console.error("getPendingPause failed", error);
    return null;
  }
}

/**
 * Where the lock stands for an app (the first lockable one by default), for
 * the pause page, Today and the assistant. Never throws: "off" on failure.
 */
export async function getAppLock(
  userId: string,
  now: Date = new Date(),
  app: string = LOCKABLE_APPS[0],
): Promise<AppLockState> {
  requireCan(userId, "phone", "read");
  const todayStart = phoneDayStart(now);
  const [settings, sessions] = await Promise.all([
    getPhoneWatchSettings(userId),
    listPhoneSessionsSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000), now),
  ]);
  return loadAppLock(userId, { app, settings, sessions, now });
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
    const todayStart = phoneDayStart(now);
    const since = new Date(todayStart);
    since.setDate(since.getDate() - 8);
    const [sessions, settings, pauses] = await Promise.all([
      listPhoneSessionsSince(userId, since, now),
      getPhoneWatchSettings(userId),
      countPausesSince(userId, todayStart),
    ]);
    if (sessions.length === 0) return null;
    const firstSignalAt = sessions[0]?.start ?? null;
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

/** Today's pause answers for the pause screen: opens (they grow the wait),
 * times turned back, and this app's last picked minutes. Never throws. */
export async function getPauseDay(userId: string, since: Date, app: string): Promise<PauseDay> {
  requireCan(userId, "phone", "read");
  try {
    const answers = await listEventsOfTypeSince(userId, PHONE_PAUSE_ANSWERED_EVENT, since, { limit: 500 });
    return pauseDay(
      answers.map((event) => ({ at: event.at, app: metaApp(event.meta), meta: event.meta })),
      app,
    );
  } catch (error) {
    console.error("getPauseDay failed", error);
    return pauseDay([], app);
  }
}

// ── Screen Time from the Mac ───────────────────────────────────────────────

export type ScreenTimeSyncInput = {
  from: Date;
  through: Date;
  /** Apps the Mac looked for in [from, through]. */
  apps: string[];
  sessions: { app: string; start: Date; end: Date }[];
};

/** Store one Mac sync. Sessions outside [from, through] or over 6 h are dropped. */
export async function recordScreenTimeSync(
  userId: string,
  input: ScreenTimeSyncInput,
): Promise<{ stored: number }> {
  requireCan(userId, "phone", "write");
  const from = input.from.getTime();
  const through = input.through.getTime();
  const sessions = input.sessions
    .map((session) => ({ app: normalizeAppName(session.app), start: session.start, end: session.end }))
    .filter(
      (session): session is { app: string; start: Date; end: Date } =>
        session.app != null &&
        session.end.getTime() > session.start.getTime() &&
        session.end.getTime() - session.start.getTime() <= 6 * 3_600_000 &&
        session.end.getTime() <= through + 60_000 &&
        session.end.getTime() >= from,
    )
    .slice(0, SCREEN_TIME_BATCH_MAX);
  await recordEvent({
    userId,
    tool: "phone",
    type: PHONE_SCREEN_TIME_SYNCED_EVENT,
    meta: {
      from: input.from.toISOString(),
      through: input.through.toISOString(),
      apps: input.apps.map((app) => normalizeAppName(app)).filter((app): app is string => app != null).slice(0, 40),
      sessions: sessions.map((session) => ({
        app: session.app,
        start: session.start.toISOString(),
        end: session.end.toISOString(),
      })),
    },
  });
  return { stored: sessions.length };
}

function batchFromMeta(meta: unknown): MacScreenTimeBatch | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as { from?: unknown; through?: unknown; apps?: unknown; sessions?: unknown };
  const from = typeof m.from === "string" ? new Date(m.from) : null;
  const through = typeof m.through === "string" ? new Date(m.through) : null;
  if (!from || !through || !Number.isFinite(from.getTime()) || !Number.isFinite(through.getTime())) return null;
  const sessions: MacScreenTimeBatch["sessions"] = [];
  for (const raw of Array.isArray(m.sessions) ? m.sessions : []) {
    const r = raw as { app?: unknown; start?: unknown; end?: unknown };
    if (typeof r.app !== "string" || typeof r.start !== "string" || typeof r.end !== "string") continue;
    const start = new Date(r.start);
    const end = new Date(r.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    sessions.push({ app: r.app, start, end });
  }
  const apps = Array.isArray(m.apps) ? m.apps.filter((a): a is string => typeof a === "string") : [];
  return { from, through, apps, sessions };
}

/**
 * Mac syncs that can hold sessions after `since`. A session is always synced
 * after it happened, so syncs recorded before `since` can't hold later ones.
 */
async function listScreenTimeBatchesSince(userId: string, since: Date): Promise<MacScreenTimeBatch[]> {
  try {
    const events = await listEventsOfTypeSince(userId, PHONE_SCREEN_TIME_SYNCED_EVENT, since, { limit: 2000 });
    return events.map((event) => batchFromMeta(event.meta)).filter((b): b is MacScreenTimeBatch => b != null);
  } catch (error) {
    console.error("listScreenTimeBatchesSince failed", error);
    return [];
  }
}

/**
 * Phone app sessions since a moment: the Mac's Screen Time sessions where it
 * has synced, the Shortcuts signals everywhere else. Never throws.
 */
export async function listPhoneSessionsSince(
  userId: string,
  since: Date,
  now: Date = new Date(),
): Promise<AppUseSession[]> {
  requireCan(userId, "phone", "read");
  const [records, batches] = await Promise.all([
    listAppUseSince(userId, since),
    listScreenTimeBatchesSince(userId, since),
  ]);
  return mergeMacSessions(appUseSessions(records, now), macSessionsFromBatches(batches)).filter(
    (session) => session.end.getTime() > since.getTime(),
  );
}

/** Where the Mac job should resume, and when it last synced. */
export async function getScreenTimeSyncState(
  userId: string,
): Promise<{ lastThrough: string | null; lastSyncAt: string | null }> {
  requireCan(userId, "phone", "read");
  try {
    const event = await findLatestEvent(userId, PHONE_SCREEN_TIME_SYNCED_EVENT);
    const batch = event ? batchFromMeta(event.meta) : null;
    return { lastThrough: batch?.through.toISOString() ?? null, lastSyncAt: event?.at.toISOString() ?? null };
  } catch (error) {
    console.error("getScreenTimeSyncState failed", error);
    return { lastThrough: null, lastSyncAt: null };
  }
}
