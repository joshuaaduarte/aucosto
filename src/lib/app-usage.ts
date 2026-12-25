// Phone app use, from iOS Shortcuts "App" automations (app opened / app
// closed). Pure: turns the raw opened/closed signals into sessions and
// per-app totals. Server reads live in src/lib/services/phone.ts.
//
// The signals are noisy by nature, so the rules are forgiving:
// - A "closed" without an app name closes whatever is open (one shared
//   "Is Closed" automation can cover every app).
// - Opening another app ends the one before it (iOS has one foreground app).
// - A session with no close is capped (default 2 h) instead of running on.
// - A session whose end is only a guess (no close came: the phone was locked,
//   or another app opened much later) counts at most APP_USE_GUESS_MINUTES.
//   iOS has no "phone locked" automation, so open Instagram + lock the phone
//   sends no close at all (Josh, 2026-12-15).
// - A repeated "opened" for an app that's already open is ignored.

export type AppUseAction = "opened" | "closed";

export type AppUseSignal = {
  app: string | null;
  action: AppUseAction;
  at: Date;
};

/** Phone time starts over at 4 AM, not midnight (Josh, 2026-12-25): scrolling
 *  past midnight belongs to the night before, so a morning starts at zero. */
export const PHONE_DAY_START_HOUR = 4;

/** When the phone's day that contains `at` began, in local time. */
export function phoneDayStart(at: Date): Date {
  const start = new Date(at);
  if (start.getHours() < PHONE_DAY_START_HOUR) start.setDate(start.getDate() - 1);
  start.setHours(PHONE_DAY_START_HOUR, 0, 0, 0);
  return start;
}

export type AppUseSession = {
  app: string;
  start: Date;
  end: Date;
  /** Still open: no close yet and under the cap. */
  ongoing: boolean;
  /** Ended by the cap or by another app opening, not by a real close. */
  inferredEnd: boolean;
  /** Read from the iPhone's own Screen Time record (synced to the Mac). */
  fromMac?: boolean;
};

export type AppUseTotal = {
  app: string;
  minutes: number;
  sessions: number;
};

export const APP_USE_DEFAULT_CAP_MINUTES = 120;
/** How long a session with no close is assumed to have lasted, at most. */
export const APP_USE_GUESS_MINUTES = 15;
export const APP_NAME_MAX = 60;

/** Trim, collapse spaces, cap the length; "" means "no app given". */
export function normalizeAppName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim().slice(0, APP_NAME_MAX);
  return name.length > 0 ? name : null;
}

export function appUseSessions(
  signals: AppUseSignal[],
  now: Date,
  options: { capMinutes?: number; guessMinutes?: number } = {},
): AppUseSession[] {
  const capMs = (options.capMinutes ?? APP_USE_DEFAULT_CAP_MINUTES) * 60_000;
  const guessMs = Math.min(capMs, (options.guessMinutes ?? APP_USE_GUESS_MINUTES) * 60_000);
  const sorted = [...signals]
    .filter((s) => Number.isFinite(s.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const sessions: AppUseSession[] = [];
  let open: { app: string; start: Date } | null = null;

  const close = (at: Date, inferred: boolean) => {
    if (!open) return;
    const capEnd = open.start.getTime() + (inferred ? guessMs : capMs);
    const capped = at.getTime() > capEnd;
    sessions.push({
      app: open.app,
      start: open.start,
      end: capped ? new Date(capEnd) : at,
      ongoing: false,
      inferredEnd: inferred || capped,
    });
    open = null;
  };

  for (const signal of sorted) {
    const app = normalizeAppName(signal.app);
    if (signal.action === "opened") {
      if (!app) continue;
      if (open && sameApp(open.app, app)) continue;
      close(signal.at, true);
      open = { app, start: signal.at };
    } else {
      if (!open) continue;
      if (app && !sameApp(open.app, app)) continue;
      close(signal.at, false);
    }
  }

  if (open) {
    const current: { app: string; start: Date } = open;
    const capEnd = current.start.getTime() + guessMs;
    if (now.getTime() <= capEnd) {
      sessions.push({ app: current.app, start: current.start, end: now, ongoing: true, inferredEnd: false });
    } else {
      sessions.push({
        app: current.app,
        start: current.start,
        end: new Date(capEnd),
        ongoing: false,
        inferredEnd: true,
      });
    }
  }
  return sessions;
}

/** Minutes per app (most first), counting only the part inside [from, to). */
export function appUseTotals(sessions: AppUseSession[], from: Date, to: Date): AppUseTotal[] {
  const byApp = new Map<string, AppUseTotal>();
  for (const session of sessions) {
    const start = Math.max(session.start.getTime(), from.getTime());
    const end = Math.min(session.end.getTime(), to.getTime());
    if (end <= start) continue;
    const key = session.app.toLowerCase();
    const total = byApp.get(key) ?? { app: session.app, minutes: 0, sessions: 0 };
    total.minutes += (end - start) / 60_000;
    total.sessions += 1;
    byApp.set(key, total);
  }
  return [...byApp.values()]
    .map((t) => ({ ...t, minutes: Math.round(t.minutes) }))
    .sort((a, b) => b.minutes - a.minutes || a.app.localeCompare(b.app));
}

function sameApp(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

// ── Phone time inside tracked time ─────────────────────────────────────────

export type PhoneEntryLike = {
  id: string;
  label: string | null;
  category: string | null;
  startedAt: Date;
  endedAt: Date | null;
};

export type PhoneDuringEntry = {
  entryId: string;
  label: string;
  category: string | null;
  minutes: number;
  /** Apps used during this entry, most minutes first. */
  apps: AppUseTotal[];
};

export type PhoneDaySummary = {
  /** All phone app time in the window. */
  totalMinutes: number;
  apps: AppUseTotal[];
  /** The part of it that happened while a timer was running. */
  duringTrackedMinutes: number;
  /** Entries with at least a minute of phone time, most first. */
  duringEntries: PhoneDuringEntry[];
  sessionCount: number;
};

/**
 * The day's phone time, and how much of it landed inside tracked time (a
 * "focus" timer with Instagram open is the accountability signal). Entries
 * can't overlap each other in practice; if they do, each counts its own share.
 */
export function phoneDaySummary(
  sessions: AppUseSession[],
  entries: PhoneEntryLike[],
  from: Date,
  to: Date,
  now: Date,
): PhoneDaySummary {
  const apps = appUseTotals(sessions, from, to);
  const totalMinutes = apps.reduce((sum, a) => sum + a.minutes, 0);
  const inWindow = sessions.filter((s) => s.end > from && s.start < to);

  const duringEntries: PhoneDuringEntry[] = [];
  let duringMs = 0;
  for (const entry of entries) {
    const entryStart = Math.max(entry.startedAt.getTime(), from.getTime());
    const entryEnd = Math.min((entry.endedAt ?? now).getTime(), to.getTime());
    if (entryEnd <= entryStart) continue;
    const entryApps = appUseTotals(inWindow, new Date(entryStart), new Date(entryEnd));
    const ms = inWindow.reduce((sum, s) => {
      const start = Math.max(s.start.getTime(), entryStart);
      const end = Math.min(s.end.getTime(), entryEnd);
      return end > start ? sum + (end - start) : sum;
    }, 0);
    duringMs += ms;
    const minutes = Math.round(ms / 60_000);
    if (minutes < 1) continue;
    duringEntries.push({
      entryId: entry.id,
      label: entry.label?.trim() || entry.category || "Untitled",
      category: entry.category,
      minutes,
      apps: entryApps.filter((a) => a.minutes > 0),
    });
  }
  duringEntries.sort((a, b) => b.minutes - a.minutes);

  return {
    totalMinutes,
    apps,
    duringTrackedMinutes: Math.round(duringMs / 60_000),
    duringEntries,
    sessionCount: inWindow.length,
  };
}

// ── Screen Time sessions from the Mac ──────────────────────────────────────
// The iPhone's Screen Time record syncs to the Mac (Share Across Devices); a
// Mac job sends watched-app sessions with the window it read ([from, through]).
// Inside that window the Mac's sessions are the truth (real opens and closes,
// locking included); outside it the Shortcuts signals still count.

export type MacScreenTimeBatch = {
  from: Date;
  through: Date;
  /** Apps the Mac looked for. Shortcuts signals for other apps still count. */
  apps: string[];
  sessions: { app: string; start: Date; end: Date }[];
};

export type MacSessions = {
  sessions: AppUseSession[];
  /** Per app (lowercase): merged windows the Mac has read. */
  covered: Map<string, [number, number][]>;
};

function mergeWindows(windows: [number, number][]): [number, number][] {
  const sorted = [...windows].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Mac sessions (deduped by app + start) and the windows each app is covered. */
export function macSessionsFromBatches(batches: MacScreenTimeBatch[]): MacSessions {
  const byKey = new Map<string, AppUseSession>();
  const windows = new Map<string, [number, number][]>();
  for (const batch of batches) {
    if (batch.through.getTime() > batch.from.getTime()) {
      for (const raw of batch.apps) {
        const app = normalizeAppName(raw);
        if (!app) continue;
        const list = windows.get(app.toLowerCase()) ?? [];
        list.push([batch.from.getTime(), batch.through.getTime()]);
        windows.set(app.toLowerCase(), list);
      }
    }
    for (const raw of batch.sessions) {
      const app = normalizeAppName(raw.app);
      if (!app || !(raw.end.getTime() > raw.start.getTime())) continue;
      const key = `${app.toLowerCase()}|${raw.start.getTime()}`;
      const prev = byKey.get(key);
      if (prev && prev.end.getTime() >= raw.end.getTime()) continue;
      byKey.set(key, { app, start: raw.start, end: raw.end, ongoing: false, inferredEnd: false, fromMac: true });
    }
  }
  const covered = new Map<string, [number, number][]>();
  for (const [app, list] of windows) covered.set(app, mergeWindows(list));
  return {
    sessions: [...byKey.values()].sort((a, b) => a.start.getTime() - b.start.getTime()),
    covered,
  };
}

/**
 * Every Mac session, plus Shortcuts sessions outside the windows the Mac has
 * read for that app. A Shortcuts session that straddles a window edge keeps
 * only the part outside it.
 */
export function mergeMacSessions(shortcuts: AppUseSession[], mac: MacSessions): AppUseSession[] {
  const kept: AppUseSession[] = [];
  for (const session of shortcuts) {
    let pieces: [number, number][] = [[session.start.getTime(), session.end.getTime()]];
    for (const [a, b] of mac.covered.get(session.app.toLowerCase()) ?? []) {
      const next: [number, number][] = [];
      for (const [s, e] of pieces) {
        if (e <= a || s >= b) {
          next.push([s, e]);
          continue;
        }
        if (s < a) next.push([s, a]);
        if (e > b) next.push([b, e]);
      }
      pieces = next;
    }
    for (const [s, e] of pieces) {
      if (e - s < 1_000) continue;
      kept.push({ ...session, start: new Date(s), end: new Date(e) });
    }
  }
  return [...kept, ...mac.sessions].sort((a, b) => a.start.getTime() - b.start.getTime());
}
