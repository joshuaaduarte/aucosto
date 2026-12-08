// Phone app use, posted by iOS Shortcuts "App" automations (app opened / app
// closed) or the iPhone app's "Log app use" intent. See docs/phone-app-use.md.
//
// Auth: the iPhone app's signed device token (its "Log app use" intent), a
// signed-in session (the app's own web view, the Settings panel), or
// for Shortcuts the same bearer token as location ingest
// (LOCATION_WEBHOOK_SECRET), which resolves to the owner.
//
//   curl -X POST https://<host>/api/phone/app-use \
//     -H "Authorization: Bearer $LOCATION_WEBHOOK_SECRET" \
//     -H "Content-Type: application/json" \
//     -d '{"app":"Instagram","action":"opened"}'
//
// GET (session only) returns the setup panel's summary: recent signals and
// today's minutes per app.

import { NextResponse } from "next/server";
import { z } from "zod";
import { bearerMatches } from "@/lib/bearer";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { deviceTokenFromHeader } from "@/lib/device-token";
import { resolveOwnerUserId } from "@/lib/owner";
import { getViewerContext } from "@/lib/viewer-context";
import { recordAppUse, summarizeAppUse } from "@/lib/services/phone";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // Optional for "closed": one shared "Is Closed" automation can cover every app.
  app: z.string().max(200).nullish(),
  action: z.enum(["opened", "closed"]),
  at: z.string().datetime({ offset: true }).optional(),
});

type Resolved = { userId: string } | { error: string; status: number };

async function resolveUser(request: Request): Promise<Resolved> {
  const authorization = request.headers.get("authorization");
  // The iPhone app's "Log app use" intent sends its signed device token.
  if (deviceTokenFromHeader(authorization)) {
    const viewer = await resolveDeviceViewer(request);
    if (!viewer) return { error: "Unauthorized.", status: 401 };
    if (!isOwnerViewer(viewer)) {
      return { error: "Phone app use is only for the account owner.", status: 403 };
    }
    return { userId: viewer.effectiveUserId };
  }
  if (authorization) {
    const secret = process.env.LOCATION_WEBHOOK_SECRET?.trim();
    if (!secret || !bearerMatches(authorization, secret)) {
      return { error: "Unauthorized.", status: 401 };
    }
    const userId = await resolveOwnerUserId();
    return userId ? { userId } : { error: "No owner user found.", status: 500 };
  }
  const context = await getViewerContext();
  if (!context) return { error: "Not signed in.", status: 401 };
  if (context.role === "partner") {
    return { error: "Phone app use is only for the account owner.", status: 403 };
  }
  return { userId: context.effectiveUserId };
}

export async function POST(request: Request) {
  const resolved = await resolveUser(request);
  if ("error" in resolved) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const app = parsed.data.app?.trim() || null;
  if (parsed.data.action === "opened" && !app) {
    return NextResponse.json({ error: "Say which app was opened." }, { status: 400 });
  }
  const result = await recordAppUse(resolved.userId, {
    app,
    action: parsed.data.action,
    at: parsed.data.at ? new Date(parsed.data.at) : undefined,
  });
  if (!result.ok) {
    return NextResponse.json({ error: "Too many app signals this hour." }, { status: 429 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function GET() {
  const context = await getViewerContext();
  if (!context) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (context.role === "partner") return NextResponse.json({ error: "Owner only." }, { status: 403 });
  return NextResponse.json(await summarizeAppUse(context.effectiveUserId));
}
