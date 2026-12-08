// Links the iPhone app on this phone to the signed-in account and returns
// the signed device token its native pieces use (widgets, Live Activity
// buttons, Control Center, Siri, the Share sheet). Called by the web view
// inside the app (session cookie), never with a device token.
// See docs/ios-app.md and src/lib/device-token.ts.

import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { createDeviceToken, newDeviceId } from "@/lib/device-token";
import { linkDevice } from "@/lib/services/devices";
import { getViewerContextForUser } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  /** Re-linking keeps the phone's id (so old push rows are reused). */
  deviceId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
  name: z.string().trim().max(120).optional(),
});

export async function POST(request: Request) {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const viewer = await getViewerContextForUser(session.user.id);
  if (!viewer || viewer.accessRemoved) {
    return NextResponse.json({ error: "No access." }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });

  const deviceId = parsed.data.deviceId ?? newDeviceId();
  await linkDevice(viewer.ownerUserId, deviceId, parsed.data.name ?? null);
  const token = createDeviceToken(
    { userId: viewer.ownerUserId, deviceId, issuedAt: new Date() },
    secret,
  );
  return NextResponse.json({
    token,
    deviceId,
    role: viewer.role,
    name: viewer.displayName,
  });
}
