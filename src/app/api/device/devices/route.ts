// The phones linked to this account (Settings → This iPhone), and
// "Sign out this iPhone", which revokes its device token and push tokens.

import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveDeviceViewer } from "@/lib/device-auth";
import { listLinkedDevices, unlinkDevice } from "@/lib/services/devices";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const devices = await listLinkedDevices(viewer.ownerUserId);
  return NextResponse.json({ devices });
}

const bodySchema = z.object({ deviceId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) });

export async function DELETE(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  // A phone may sign itself out; the web session may sign out any of its phones.
  if (viewer.via === "device" && viewer.deviceId !== parsed.data.deviceId) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  await unlinkDevice(viewer.ownerUserId, parsed.data.deviceId);
  return NextResponse.json({ ok: true });
}
