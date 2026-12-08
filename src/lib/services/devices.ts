// The iPhone app's devices: which phones are linked to an account, their
// APNs push tokens, and their Live Activity tokens — plus the sends that use
// them (alerts with buttons, silent widget refreshes, Live Activity pushes).
//
// Storage: rows in the existing PushSubscription table, told apart by the
// endpoint prefix, so the app needs no new table (docs/ios-app.md):
//
//   device:<deviceId>    linked device (its signed token is honoured)
//                        userAgent = device name
//   apns:<deviceId>      p256dh = APNs device token, auth = environment
//   la-start:<deviceId>  p256dh = Live Activity push-to-start token, auth = env
//   la:<deviceId>        p256dh = the running timer activity's update token,
//                        auth = env, userAgent = the time entry id it shows
//
// Web Push rows keep their https:// endpoints; src/lib/services/push.ts only
// sends Web Push to those, and calls sendNativeAlert here for the rest.

import "server-only";
import { prisma } from "@/lib/prisma";
import { requireCan } from "@/lib/auth/can";
import { recordEvent } from "@/lib/services/events";
import { isDeadDeviceToken, sendApns, type ApnsEnvironment } from "@/lib/apns";

const DEVICE = "device:";
const APNS = "apns:";
const LA_START = "la-start:";
const LA = "la:";

/** Endpoint prefixes that belong to the iPhone app (not Web Push). */
export const NATIVE_ENDPOINT_PREFIXES = [DEVICE, APNS, LA_START, LA] as const;

function env(value: string | null | undefined): ApnsEnvironment {
  return value === "development" ? "development" : "production";
}

function cleanDeviceId(deviceId: string): string {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) throw new Error("Invalid device id.");
  return deviceId;
}

async function upsertRow(
  userId: string,
  endpoint: string,
  values: { p256dh: string; auth: string; userAgent?: string | null },
): Promise<void> {
  await prisma.pushSubscription.upsert({
    where: { userId_endpoint: { userId, endpoint } },
    create: { userId, endpoint, ...values, userAgent: values.userAgent ?? null },
    update: { ...values, userAgent: values.userAgent ?? null },
  });
}

// ── Linking ──────────────────────────────────────────────────────────────

export async function linkDevice(
  userId: string,
  deviceId: string,
  name: string | null,
): Promise<void> {
  requireCan(userId, "push", "write");
  cleanDeviceId(deviceId);
  await upsertRow(userId, `${DEVICE}${deviceId}`, {
    p256dh: "native",
    auth: "linked",
    userAgent: name?.slice(0, 120) ?? "iPhone",
  });
  await recordEvent({ userId, tool: "push", type: "push.device_linked", refId: deviceId });
}

/** Whether a device token for this device is still honoured. Never throws. */
export async function isDeviceLinked(userId: string, deviceId: string): Promise<boolean> {
  try {
    const row = await prisma.pushSubscription.findUnique({
      where: { userId_endpoint: { userId, endpoint: `${DEVICE}${deviceId}` } },
      select: { id: true },
    });
    return Boolean(row);
  } catch (error) {
    console.error("[devices] link check failed", error);
    return false;
  }
}

export async function unlinkDevice(userId: string, deviceId: string): Promise<void> {
  requireCan(userId, "push", "write");
  await prisma.pushSubscription.deleteMany({
    where: {
      userId,
      endpoint: { in: NATIVE_ENDPOINT_PREFIXES.map((prefix) => `${prefix}${deviceId}`) },
    },
  });
  await recordEvent({ userId, tool: "push", type: "push.device_unlinked", refId: deviceId });
}

export type LinkedDevice = {
  deviceId: string;
  name: string;
  linkedAt: Date;
  hasPush: boolean;
};

export async function listLinkedDevices(userId: string): Promise<LinkedDevice[]> {
  requireCan(userId, "push", "read");
  try {
    const rows = await prisma.pushSubscription.findMany({
      where: { userId, OR: [{ endpoint: { startsWith: DEVICE } }, { endpoint: { startsWith: APNS } }] },
      orderBy: { createdAt: "asc" },
    });
    const withPush = new Set(
      rows.filter((row) => row.endpoint.startsWith(APNS)).map((row) => row.endpoint.slice(APNS.length)),
    );
    return rows
      .filter((row) => row.endpoint.startsWith(DEVICE))
      .map((row) => {
        const deviceId = row.endpoint.slice(DEVICE.length);
        return {
          deviceId,
          name: row.userAgent ?? "iPhone",
          linkedAt: row.createdAt,
          hasPush: withPush.has(deviceId),
        };
      });
  } catch (error) {
    console.error("[devices] list failed", error);
    return [];
  }
}

// ── Token registration (from the app, with the device token) ─────────────

export async function registerDevicePush(
  userId: string,
  deviceId: string,
  input: { apnsToken: string; environment: ApnsEnvironment },
): Promise<void> {
  requireCan(userId, "push", "write");
  await upsertRow(userId, `${APNS}${cleanDeviceId(deviceId)}`, {
    p256dh: input.apnsToken,
    auth: input.environment,
  });
}

export async function registerLiveActivityStartToken(
  userId: string,
  deviceId: string,
  input: { token: string; environment: ApnsEnvironment },
): Promise<void> {
  requireCan(userId, "push", "write");
  await upsertRow(userId, `${LA_START}${cleanDeviceId(deviceId)}`, {
    p256dh: input.token,
    auth: input.environment,
  });
}

/** The phone is showing a timer activity for `entryId`; this is its update token. */
export async function registerLiveActivity(
  userId: string,
  deviceId: string,
  input: { token: string; environment: ApnsEnvironment; entryId: string },
): Promise<void> {
  requireCan(userId, "push", "write");
  await upsertRow(userId, `${LA}${cleanDeviceId(deviceId)}`, {
    p256dh: input.token,
    auth: input.environment,
    userAgent: input.entryId,
  });
}

export async function clearLiveActivity(userId: string, deviceId: string): Promise<void> {
  requireCan(userId, "push", "write");
  await prisma.pushSubscription.deleteMany({
    where: { userId, endpoint: `${LA}${deviceId}` },
  });
}

// ── Reads for senders ────────────────────────────────────────────────────

export type NativePushTargets = {
  apns: Array<{ id: string; deviceId: string; token: string; environment: ApnsEnvironment }>;
  liveActivityStart: Array<{ id: string; deviceId: string; token: string; environment: ApnsEnvironment }>;
  liveActivities: Array<{
    id: string;
    deviceId: string;
    token: string;
    environment: ApnsEnvironment;
    entryId: string | null;
  }>;
};

const EMPTY_TARGETS: NativePushTargets = { apns: [], liveActivityStart: [], liveActivities: [] };

/** Every native push target for a user. Empty (never throws) on failure. */
export async function listNativePushTargets(userId: string): Promise<NativePushTargets> {
  try {
    const rows = await prisma.pushSubscription.findMany({
      where: {
        userId,
        OR: [
          { endpoint: { startsWith: APNS } },
          { endpoint: { startsWith: LA_START } },
          { endpoint: { startsWith: LA } },
        ],
      },
    });
    const targets: NativePushTargets = { apns: [], liveActivityStart: [], liveActivities: [] };
    for (const row of rows) {
      if (row.endpoint.startsWith(APNS)) {
        targets.apns.push({
          id: row.id,
          deviceId: row.endpoint.slice(APNS.length),
          token: row.p256dh,
          environment: env(row.auth),
        });
      } else if (row.endpoint.startsWith(LA_START)) {
        targets.liveActivityStart.push({
          id: row.id,
          deviceId: row.endpoint.slice(LA_START.length),
          token: row.p256dh,
          environment: env(row.auth),
        });
      } else if (row.endpoint.startsWith(LA)) {
        targets.liveActivities.push({
          id: row.id,
          deviceId: row.endpoint.slice(LA.length),
          token: row.p256dh,
          environment: env(row.auth),
          entryId: row.userAgent,
        });
      }
    }
    return targets;
  } catch (error) {
    console.error("[devices] push targets read failed", error);
    return EMPTY_TARGETS;
  }
}

async function dropRow(id: string): Promise<void> {
  await prisma.pushSubscription.delete({ where: { id } }).catch(() => {});
}

// ── Sends ────────────────────────────────────────────────────────────────

export type NativeAlert = {
  title: string;
  body: string;
  /** In-app path to open on tap. */
  url?: string;
  /** Notification category: decides which buttons iOS shows (see the app). */
  category?: string;
  /** Extra string values the buttons send back (entry id, block id...). */
  data?: Record<string, string>;
  /** Groups related notifications, and replaces an older one with the same id. */
  collapseId?: string;
};

/** Alert every phone with push on. Returns how many accepted. Never throws. */
export async function sendNativeAlert(userId: string, alert: NativeAlert): Promise<number> {
  const { apns } = await listNativePushTargets(userId);
  let sent = 0;
  for (const target of apns) {
    const result = await sendApns({
      deviceToken: target.token,
      environment: target.environment,
      pushType: "alert",
      collapseId: alert.collapseId,
      payload: {
        aps: {
          alert: { title: alert.title, body: alert.body },
          sound: "default",
          ...(alert.category ? { category: alert.category } : {}),
          "thread-id": alert.category ?? "aucosto",
        },
        url: alert.url ?? "/app",
        ...(alert.data ?? {}),
      },
    });
    if (!result) return sent; // APNs not configured
    if (result.ok) sent += 1;
    else if (isDeadDeviceToken(result)) await dropRow(target.id);
  }
  return sent;
}

/** Silent push: the app wakes, refreshes widgets and its Live Activity. */
export async function sendNativeRefresh(userId: string, reason: string): Promise<number> {
  const { apns } = await listNativePushTargets(userId);
  let sent = 0;
  for (const target of apns) {
    const result = await sendApns({
      deviceToken: target.token,
      environment: target.environment,
      pushType: "background",
      payload: { aps: { "content-available": 1 }, refresh: reason },
    });
    if (!result) return sent;
    if (result.ok) sent += 1;
    else if (isDeadDeviceToken(result)) await dropRow(target.id);
  }
  return sent;
}

export type LiveActivityPush = {
  event: "start" | "update" | "end";
  contentState: Record<string, unknown>;
  /** Start only: the ActivityAttributes type name and its static values. */
  attributesType?: string;
  attributes?: Record<string, unknown>;
  staleDate?: Date | null;
  dismissalDate?: Date | null;
  alert?: { title: string; body: string } | null;
  relevanceScore?: number;
};

export function liveActivityPayload(push: LiveActivityPush, now: Date = new Date()) {
  const aps: Record<string, unknown> = {
    timestamp: Math.floor(now.getTime() / 1000),
    event: push.event,
    "content-state": push.contentState,
  };
  if (push.event === "start") {
    aps["attributes-type"] = push.attributesType;
    aps.attributes = push.attributes ?? {};
  }
  if (push.staleDate) aps["stale-date"] = Math.floor(push.staleDate.getTime() / 1000);
  if (push.dismissalDate) aps["dismissal-date"] = Math.floor(push.dismissalDate.getTime() / 1000);
  if (push.relevanceScore !== undefined) aps["relevance-score"] = push.relevanceScore;
  if (push.alert) aps.alert = { title: push.alert.title, body: push.alert.body, sound: "default" };
  return { aps };
}

/** Send one Live Activity push to a token. False when it didn't land. */
export async function sendLiveActivityPush(
  target: { id: string; token: string; environment: ApnsEnvironment },
  push: LiveActivityPush,
): Promise<boolean> {
  const result = await sendApns({
    deviceToken: target.token,
    environment: target.environment,
    pushType: "liveactivity",
    priority: push.alert || push.event !== "update" ? 10 : 5,
    payload: liveActivityPayload(push),
  });
  if (!result) return false;
  if (!result.ok && isDeadDeviceToken(result)) await dropRow(target.id);
  return result.ok;
}
