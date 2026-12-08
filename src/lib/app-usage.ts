// Phone app use, from iOS Shortcuts "App" automations (app opened / app
// closed). Pure: turns the raw opened/closed signals into sessions and
// per-app totals. Server reads live in src/lib/services/phone.ts.
//
// The signals are noisy by nature, so the rules are forgiving:
// - A "closed" without an app name closes whatever is open (one shared
//   "Is Closed" automation can cover every app).
// - Opening another app ends the one before it (iOS has one foreground app).
// - A session with no close is capped (default 2 h) instead of running on.
// - A repeated "opened" for an app that's already open is ignored.

export type AppUseAction = "opened" | "closed";

export type AppUseSignal = {
  app: string | null;
  action: AppUseAction;
  at: Date;
};

export type AppUseSession = {
  app: string;
  start: Date;
  end: Date;
  /** Still open: no close yet and under the cap. */
  ongoing: boolean;
  /** Ended by the cap or by another app opening, not by a real close. */
  inferredEnd: boolean;
};

export type AppUseTotal = {
  app: string;
  minutes: number;
  sessions: number;
};

export const APP_USE_DEFAULT_CAP_MINUTES = 120;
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
  options: { capMinutes?: number } = {},
): AppUseSession[] {
  const capMs = (options.capMinutes ?? APP_USE_DEFAULT_CAP_MINUTES) * 60_000;
  const sorted = [...signals]
    .filter((s) => Number.isFinite(s.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const sessions: AppUseSession[] = [];
  let open: { app: string; start: Date } | null = null;

  const close = (at: Date, inferred: boolean) => {
    if (!open) return;
    const capEnd = open.start.getTime() + capMs;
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
    const capEnd = current.start.getTime() + capMs;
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
