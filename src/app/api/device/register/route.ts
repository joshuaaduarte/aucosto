// The iPhone app reports its push tokens here (device token auth):
// - apnsToken: notifications with buttons + silent widget refreshes
// - liveActivityStartToken: lets the server start the lock-screen timer
// - liveActivity: the running timer activity's update token (or clear)
// Stored by src/lib/services/devices.ts.

import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveDeviceViewer } from "@/lib/device-auth";
import {
  clearLiveActivity,
  registerDevicePush,
  registerLiveActivity,
  registerLiveActivityStartToken,
} from "@/lib/services/devices";

export const dynamic = "force-dynamic";

const token = z.string().regex(/^[0-9a-fA-F]{32,400}$/);
const environment = z.enum(["development", "production"]).default("production");

const bodySchema = z.object({
  environment,
  apnsToken: token.optional(),
  liveActivityStartToken: token.optional(),
  liveActivity: z
    .union([
      z.object({ entryId: z.string().min(1).max(64), token }),
      z.object({ clear: z.literal(true) }),
    ])
    .optional(),
});

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer || !viewer.deviceId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  const { apnsToken, liveActivityStartToken, liveActivity } = parsed.data;
  const userId = viewer.ownerUserId;
  const env = parsed.data.environment;

  if (apnsToken) await registerDevicePush(userId, viewer.deviceId, { apnsToken, environment: env });
  if (liveActivityStartToken && viewer.role === "owner") {
    await registerLiveActivityStartToken(userId, viewer.deviceId, {
      token: liveActivityStartToken,
      environment: env,
    });
  }
  if (liveActivity && viewer.role === "owner") {
    if ("clear" in liveActivity) await clearLiveActivity(userId, viewer.deviceId);
    else {
      await registerLiveActivity(userId, viewer.deviceId, {
        token: liveActivity.token,
        environment: env,
        entryId: liveActivity.entryId,
      });
    }
  }
  return NextResponse.json({ ok: true });
}
