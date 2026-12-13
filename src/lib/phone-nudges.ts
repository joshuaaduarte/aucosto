// Phone nudges: the blunt side of phone app use (docs/phone-app-use.md).
//
// - The headline: the app that ate the most of today, how often it was
//   opened, and how that compares with the same point of a usual day.
// - The interrupt: when a watched app opens, the iPhone app schedules local
//   notifications ("10 min on Instagram") that the next "closed" signal
//   cancels. The server writes their text from today's numbers.
// - The pause: a watched app can bounce to a 5-second Aucosto screen first
//   (the one sec approach). "Open anyway" grants a short pass so it doesn't
//   loop. In the one sec study (PNAS 2023) the easy "don't open" plus the
//   short wait cut opens; the message alone did nothing. So the copy stays
//   plain facts and the buttons do the work.
//
// Pure: no DB. Settings and answers are events (phone.watch_set,
// phone.pause_answered), read in src/lib/services/phone.ts.

import { appUseTotals, type AppUseSession } from "./app-usage";

/** Watched until changed: the feeds that are easy to fall into. */
export const DEFAULT_WATCHED_APPS = ["Instagram", "TikTok", "YouTube"] as const;
/** "Open anyway" lets the app open without a pause for this long. */
export const PAUSE_PASS_MINUTES = 15;
/** Minutes into a session when the interrupt fires; closing cancels the rest. */
export const NUDGE_AFTER_MINUTES = [10, 25, 45] as const;
/** An "opened" signal older than this is a replay (offline queue): no pause, no nudge. */
export const LIVE_SIGNAL_MS = 2 * 60_000;
/** Days of history before "your usual" means anything. */
export const USUAL_MIN_DAYS = 3;

export type PhoneWatchSettings = {
  /** Apps that get the "N min on …" interrupt. */
  nudge: string[];
  /** Apps that bounce to the pause screen before opening. */
  pause: string[];
};

export const DEFAULT_WATCH_SETTINGS: PhoneWatchSettings = {
  nudge: [...DEFAULT_WATCHED_APPS],
  pause: [...DEFAULT_WATCHED_APPS],
};

function appList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** Settings from the newest phone.watch_set event's meta; defaults when none. */
export function watchSettingsFromMeta(meta: unknown): PhoneWatchSettings {
  if (!meta || typeof meta !== "object") return { ...DEFAULT_WATCH_SETTINGS };
  const m = meta as { nudge?: unknown; pause?: unknown };
  return {
    nudge: appList(m.nudge) ?? [...DEFAULT_WATCH_SETTINGS.nudge],
    pause: appList(m.pause) ?? [...DEFAULT_WATCH_SETTINGS.pause],
  };
}

export function includesApp(list: string[], app: string): boolean {
  const key = app.trim().toLowerCase();
  return list.some((item) => item.toLowerCase() === key);
}

export function fmtMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

/** Times each app was opened: sessions that started inside [from, to). Keyed by lowercase name. */
export function opensByApp(sessions: AppUseSession[], from: Date, to: Date): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const start = session.start.getTime();
    if (start < from.getTime() || start >= to.getTime()) continue;
    const key = session.app.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function addDays(day: Date, days: number): Date {
  const next = new Date(day);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfDay(at: Date): Date {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  return day;
}

/**
 * Average minutes on one app by this time of day, over the last `days` days
 * that come after the first signal ever (days before setup would read as 0).
 * Null with fewer than USUAL_MIN_DAYS such days.
 */
export function usualMinutesByNow(input: {
  sessions: AppUseSession[];
  app: string;
  todayStart: Date;
  now: Date;
  firstSignalAt: Date | null;
  days?: number;
}): number | null {
  const { sessions, app, todayStart, now, firstSignalAt } = input;
  if (!firstSignalAt) return null;
  const firstDay = startOfDay(firstSignalAt);
  const elapsed = now.getTime() - todayStart.getTime();
  const key = app.toLowerCase();
  let total = 0;
  let counted = 0;
  for (let d = 1; d <= (input.days ?? 7); d++) {
    const dayStart = addDays(todayStart, -d);
    if (dayStart < firstDay) break;
    const until = new Date(dayStart.getTime() + elapsed);
    const minutes = appUseTotals(sessions, dayStart, until).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
    total += minutes;
    counted += 1;
  }
  return counted >= USUAL_MIN_DAYS ? Math.round(total / counted) : null;
}

export type PhoneHeadline = {
  /** The app with the most minutes today. */
  app: string;
  minutes: number;
  opens: number;
  /** Same app, average by this time of day over the last week. */
  usualMinutes: number | null;
  /** All tracked apps today. */
  totalMinutes: number;
  totalOpens: number;
  /** Pause screen today: times it showed, and times "Don't open" won. */
  pausesShown: number;
  pausesSkipped: number;
};

export function phoneHeadline(input: {
  sessions: AppUseSession[];
  todayStart: Date;
  now: Date;
  firstSignalAt: Date | null;
  pausesShown?: number;
  pausesSkipped?: number;
}): PhoneHeadline | null {
  const { sessions, todayStart, now } = input;
  const totals = appUseTotals(sessions, todayStart, now).filter((t) => t.minutes > 0);
  const top = totals[0];
  if (!top) return null;
  const opens = opensByApp(sessions, todayStart, now);
  return {
    app: top.app,
    minutes: top.minutes,
    opens: opens.get(top.app.toLowerCase()) ?? 0,
    usualMinutes: usualMinutesByNow({ ...input, app: top.app }),
    totalMinutes: totals.reduce((sum, t) => sum + t.minutes, 0),
    totalOpens: [...opens.values()].reduce((sum, n) => sum + n, 0),
    pausesShown: input.pausesShown ?? 0,
    pausesSkipped: input.pausesSkipped ?? 0,
  };
}

/** "2.4× your usual by now", "about your usual", "half your usual", or null. */
export function usualPhrase(minutes: number, usual: number | null): string | null {
  if (usual === null) return null;
  if (usual < 5) return minutes >= 30 ? `usually under 5m by now` : null;
  const ratio = minutes / usual;
  if (ratio >= 1.3) return `${ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10}× your usual by now`;
  if (ratio <= 0.7) return `under your usual ${fmtMinutes(usual)} by now`;
  return `about your usual`;
}

/** The facts as one plain line, for the evening card and the agent snapshot. */
export function headlineText(h: PhoneHeadline): string {
  const parts = [`${h.app} ${fmtMinutes(h.minutes)}`];
  if (h.opens > 0) parts.push(`opened ${h.opens}×`);
  const usual = usualPhrase(h.minutes, h.usualMinutes);
  if (usual) parts.push(usual);
  if (h.pausesShown > 0) parts.push(`skipped ${h.pausesSkipped} of ${h.pausesShown} at the pause`);
  return parts.join(" · ");
}

export type PhoneDayBar = { day: Date; minutes: number; opens: number };

/** Minutes and opens per day for the last `days` days, today last. */
export function phoneWeek(sessions: AppUseSession[], todayStart: Date, now: Date, days = 7): PhoneDayBar[] {
  const bars: PhoneDayBar[] = [];
  for (let d = days - 1; d >= 0; d--) {
    const from = addDays(todayStart, -d);
    const to = d === 0 ? now : addDays(from, 1);
    const minutes = appUseTotals(sessions, from, to).reduce((sum, t) => sum + t.minutes, 0);
    const opens = [...opensByApp(sessions, from, to).values()].reduce((sum, n) => sum + n, 0);
    bars.push({ day: from, minutes, opens });
  }
  return bars;
}

export type PhoneNudge = {
  /** Stable per slot, so a new open replaces the old schedule. */
  id: string;
  afterMinutes: number;
  title: string;
  body: string;
  url: string;
};

export type AppOpenReply = { pause: boolean; nudges: PhoneNudge[] };

/**
 * What the iPhone app does after a watched app opens: whether to bounce to
 * the pause screen, and which notifications to schedule.
 */
export function appOpenReply(input: {
  app: string;
  settings: PhoneWatchSettings;
  /** Signal time; replays from the offline queue get nothing. */
  at: Date;
  now: Date;
  /** Newest "Open anyway" for this app, if any. */
  lastPassAt: Date | null;
  /** Minutes on this app today before this session. */
  appMinutesToday: number;
  /** What's planned at a moment, for the notification body. */
  plannedAt?: (at: Date) => string | null;
}): AppOpenReply {
  const { app, settings, at, now } = input;
  if (now.getTime() - at.getTime() > LIVE_SIGNAL_MS) return { pause: false, nudges: [] };
  const passActive =
    input.lastPassAt !== null && now.getTime() - input.lastPassAt.getTime() < PAUSE_PASS_MINUTES * 60_000;
  const pause = includesApp(settings.pause, app) && !passActive;
  const nudges: PhoneNudge[] = includesApp(settings.nudge, app)
    ? NUDGE_AFTER_MINUTES.map((after, index) => {
        const fireAt = new Date(at.getTime() + after * 60_000);
        const planned = input.plannedAt?.(fireAt) ?? null;
        const today = fmtMinutes(input.appMinutesToday + after);
        return {
          id: `app-nudge-${index}`,
          afterMinutes: after,
          title: `${after} min on ${app}`,
          body: planned ? `${today} on ${app} today. Planned now: ${planned}.` : `${today} on ${app} today.`,
          url: "/app",
        };
      })
    : [];
  return { pause, nudges };
}

/** App links for "Open anyway". Unknown apps get no button; the person opens it. */
const APP_LINKS: Record<string, string> = {
  instagram: "instagram://app",
  youtube: "youtube://",
  tiktok: "tiktok://",
  x: "twitter://",
  reddit: "reddit://",
  facebook: "fb://",
  snapchat: "snapchat://",
  threads: "barcelona://",
  linkedin: "linkedin://",
  netflix: "nflx://",
};

export function appLink(app: string): string | null {
  return APP_LINKS[app.trim().toLowerCase()] ?? null;
}
