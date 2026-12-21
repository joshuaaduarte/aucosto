// Screen Time sessions from the Mac. The iPhone's own Screen Time record
// syncs to the Mac (Screen Time → Share Across Devices); a launchd job there
// (scripts/mac-screen-time/) reads the watched apps' opens and closes and
// posts them here. See docs/phone-app-use.md.
//
// Auth: the narrow Mac key (ast1.…, shown at /app/time/mac-key), the
// assistant bearer key (ASSISTANT_API_SECRET / _SECRETS), the Shortcuts
// bearer (LOCATION_WEBHOOK_SECRET), or a signed-in owner session.
//
//   POST { from, through, apps: ["Instagram", …], sessions: [{ app, start, end }] }
//   GET  → { lastThrough, lastSyncAt, devices: { iphone, mac } }  (where the Mac job resumes)
//
// The same job can also send what the devices saw beyond the watched apps
// (src/lib/device-activity.ts), one post per device:
//   POST { device: "iphone", from, through, active: [[start, end], …] }      any app in front, no names
//   POST { device: "mac", from, through, sessions: [{ app, start, end }] }   the app in front on the Mac

import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { bearerMatches } from "@/lib/bearer";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { resolveOwnerUserId } from "@/lib/owner";
import { ensureOwnerZone } from "@/lib/owner-zone";
import { SCREEN_TIME_KEY_PREFIX, screenTimeKeyMatches } from "@/lib/screen-time-key";
import {
  DEVICE_ACTIVITY_BATCH_MAX,
  getDeviceActivitySyncState,
  recordDeviceActivity,
} from "@/lib/services/device-activity";
import {
  SCREEN_TIME_BATCH_MAX,
  getScreenTimeSyncState,
  recordScreenTimeSync,
} from "@/lib/services/phone";

export const dynamic = "force-dynamic";

const iso = z.string().datetime({ offset: true });
const bodySchema = z.object({
  from: iso,
  through: iso,
  apps: z.array(z.string().min(1).max(60)).min(1).max(40),
  sessions: z
    .array(z.object({ app: z.string().min(1).max(60), start: iso, end: iso }))
    .max(SCREEN_TIME_BATCH_MAX),
});

const deviceSchema = z.object({
  device: z.enum(["iphone", "mac"]),
  from: iso,
  through: iso,
  sessions: z.array(z.object({ app: z.string().min(1).max(60), start: iso, end: iso })).max(DEVICE_ACTIVITY_BATCH_MAX).default([]),
  active: z.array(z.tuple([iso, iso])).max(DEVICE_ACTIVITY_BATCH_MAX).default([]),
});

async function resolveUser(request: Request): Promise<string | null> {
  const authorization = request.headers.get("authorization");
  if (authorization?.includes(`${SCREEN_TIME_KEY_PREFIX}.`)) {
    const ownerId = await resolveOwnerUserId();
    const secret = process.env.AUTH_SECRET ?? "";
    if (!ownerId || !screenTimeKeyMatches(authorization, ownerId, secret)) return null;
    await ensureOwnerZone(ownerId);
    return ownerId;
  }
  const assistant = await resolveAssistantAuth(request);
  if (assistant) return assistant.userId;
  const secret = process.env.LOCATION_WEBHOOK_SECRET?.trim();
  if (secret && bearerMatches(request.headers.get("authorization"), secret)) {
    await ensureOwnerZone();
    return resolveOwnerUserId();
  }
  return null;
}

export async function POST(request: Request) {
  const userId = await resolveUser(request);
  if (!userId) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (body && typeof body === "object" && "device" in body) {
    const device = deviceSchema.safeParse(body);
    if (!device.success) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    const from = new Date(device.data.from);
    const through = new Date(device.data.through);
    if (!(through > from) || through.getTime() > Date.now() + 5 * 60_000) {
      return NextResponse.json({ error: "from must be before through, and through not in the future." }, { status: 400 });
    }
    const result = await recordDeviceActivity(userId, {
      device: device.data.device,
      from,
      through,
      sessions: device.data.sessions.map((s) => ({ app: s.app, start: new Date(s.start), end: new Date(s.end) })),
      active: device.data.active.map(([start, end]) => ({ start: new Date(start), end: new Date(end) })),
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    logger.warn(
      { route: "phone/screen-time", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) },
      "screen time sync rejected",
    );
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const from = new Date(parsed.data.from);
  const through = new Date(parsed.data.through);
  if (!(through > from) || through.getTime() > Date.now() + 5 * 60_000) {
    return NextResponse.json({ error: "from must be before through, and through not in the future." }, { status: 400 });
  }
  const result = await recordScreenTimeSync(userId, {
    from,
    through,
    apps: parsed.data.apps,
    sessions: parsed.data.sessions.map((s) => ({ app: s.app, start: new Date(s.start), end: new Date(s.end) })),
  });
  return NextResponse.json({ ok: true, ...result }, { status: 201 });
}

export async function GET(request: Request) {
  const userId = await resolveUser(request);
  if (!userId) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const [state, devices] = await Promise.all([getScreenTimeSyncState(userId), getDeviceActivitySyncState(userId)]);
  return NextResponse.json({ ...state, devices });
}
