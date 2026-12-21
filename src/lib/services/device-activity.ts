// Device activity from the Mac job: when the iPhone had any app in front (no
// names) and which app was in front on the Mac. Event log only
// (`phone.device_activity_synced`, one row per post). Rules:
// src/lib/device-activity.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { foldDeviceBatches, type DeviceActivity, type DeviceBatch, type DeviceKind } from "@/lib/device-activity";
import { normalizeAppName } from "@/lib/app-usage";
import { findLatestEvent, listEventsOfTypeSince, recordEvent } from "@/lib/services/events";

export const DEVICE_ACTIVITY_SYNCED_EVENT = "phone.device_activity_synced";
export const DEVICE_ACTIVITY_BATCH_MAX = 1000;
const MAX_SPAN_MS = 12 * 3_600_000;

export type DeviceActivityInput = {
  device: DeviceKind;
  from: Date;
  through: Date;
  sessions: { app: string; start: Date; end: Date }[];
  active: { start: Date; end: Date }[];
};

/** Store one post from the Mac job. Spans outside [from, through] or over 12 h are dropped. */
export async function recordDeviceActivity(userId: string, input: DeviceActivityInput): Promise<{ stored: number }> {
  requireCan(userId, "phone", "write");
  const from = input.from.getTime();
  const through = input.through.getTime();
  const ok = (span: { start: Date; end: Date }) =>
    span.end.getTime() > span.start.getTime() &&
    span.end.getTime() - span.start.getTime() <= MAX_SPAN_MS &&
    span.end.getTime() <= through + 60_000 &&
    span.end.getTime() >= from;
  const sessions = input.sessions
    .map((session) => ({ ...session, app: normalizeAppName(session.app) }))
    .filter((session): session is { app: string; start: Date; end: Date } => session.app != null && ok(session))
    .slice(0, DEVICE_ACTIVITY_BATCH_MAX);
  const active = input.active.filter(ok).slice(0, DEVICE_ACTIVITY_BATCH_MAX);
  await recordEvent({
    userId,
    tool: "phone",
    type: DEVICE_ACTIVITY_SYNCED_EVENT,
    // The device, so the newest post per device is one indexed lookup.
    refId: input.device,
    meta: {
      device: input.device,
      from: input.from.toISOString(),
      through: input.through.toISOString(),
      sessions: sessions.map((s) => ({ app: s.app, start: s.start.toISOString(), end: s.end.toISOString() })),
      active: active.map((s) => [s.start.toISOString(), s.end.toISOString()]),
    },
  });
  return { stored: sessions.length + active.length };
}

function batchFromMeta(meta: unknown): DeviceBatch | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as { device?: unknown; from?: unknown; through?: unknown; sessions?: unknown; active?: unknown };
  const device: DeviceKind | null = m.device === "mac" ? "mac" : m.device === "iphone" ? "iphone" : null;
  const from = new Date(String(m.from ?? ""));
  const through = new Date(String(m.through ?? ""));
  if (!device || Number.isNaN(from.getTime()) || Number.isNaN(through.getTime())) return null;
  const sessions: DeviceBatch["sessions"] = [];
  for (const raw of Array.isArray(m.sessions) ? m.sessions : []) {
    const r = raw as { app?: unknown; start?: unknown; end?: unknown };
    const start = new Date(String(r.start ?? ""));
    const end = new Date(String(r.end ?? ""));
    if (typeof r.app !== "string" || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    sessions.push({ app: r.app, start, end });
  }
  const active: DeviceBatch["active"] = [];
  for (const raw of Array.isArray(m.active) ? m.active : []) {
    if (!Array.isArray(raw)) continue;
    const start = new Date(String(raw[0] ?? ""));
    const end = new Date(String(raw[1] ?? ""));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    active.push({ start, end });
  }
  return { device, from, through, sessions, active };
}

const EMPTY: DeviceActivity = { active: [], mac: [], phoneThrough: null, macThrough: null };

/**
 * What the devices reported for the time after `since`. A span is always
 * synced after it happened, so posts recorded before `since` can't hold it.
 * Never throws.
 */
export async function getDeviceActivitySince(userId: string, since: Date): Promise<DeviceActivity> {
  requireCan(userId, "phone", "read");
  try {
    const events = await listEventsOfTypeSince(userId, DEVICE_ACTIVITY_SYNCED_EVENT, since, { limit: 2000 });
    const folded = foldDeviceBatches(events.map((event) => batchFromMeta(event.meta)).filter((b): b is DeviceBatch => b != null));
    const lo = since.getTime();
    return {
      ...folded,
      active: folded.active.filter((span) => span.end > lo),
      mac: folded.mac.filter((session) => session.end > lo),
    };
  } catch (error) {
    console.error("getDeviceActivitySince failed", error);
    return EMPTY;
  }
}

/** App sessions on the Mac alone, and how far it has reported. For looking weeks back. Never throws. */
export async function getMacActivitySince(userId: string, since: Date): Promise<Pick<DeviceActivity, "mac" | "macThrough">> {
  requireCan(userId, "phone", "read");
  try {
    const events = await listEventsOfTypeSince(userId, DEVICE_ACTIVITY_SYNCED_EVENT, since, { limit: 2000, refId: "mac" });
    const folded = foldDeviceBatches(events.map((event) => batchFromMeta(event.meta)).filter((b): b is DeviceBatch => b != null));
    return { mac: folded.mac.filter((session) => session.end > since.getTime()), macThrough: folded.macThrough };
  } catch (error) {
    console.error("getMacActivitySince failed", error);
    return { mac: [], macThrough: null };
  }
}

/** Where the Mac job resumes each device's stream. Never throws. */
export async function getDeviceActivitySyncState(userId: string): Promise<{ iphone: string | null; mac: string | null }> {
  requireCan(userId, "phone", "read");
  try {
    const [iphone, mac] = await Promise.all(
      (["iphone", "mac"] as const).map(async (device) => {
        const event = await findLatestEvent(userId, DEVICE_ACTIVITY_SYNCED_EVENT, device);
        return (event ? batchFromMeta(event.meta) : null)?.through.toISOString() ?? null;
      }),
    );
    return { iphone: iphone ?? null, mac: mac ?? null };
  } catch (error) {
    console.error("getDeviceActivitySyncState failed", error);
    return { iphone: null, mac: null };
  }
}
