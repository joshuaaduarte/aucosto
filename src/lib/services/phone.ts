// Phone app use: opened/closed signals from iOS Shortcuts "App" automations
// (and the iPhone app's "Log app use" intent). Stored as events only, no
// table: phone.app_opened / phone.app_closed with meta { app, at }. Pure
// pairing into sessions lives in src/lib/app-usage.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { countEventsSince, listEventsByTool, recordEvent } from "@/lib/services/events";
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
