// Phone app use, posted by iOS Shortcuts "App" automations (app opened / app
// closed) or the iPhone app's "Log app use" intent. See docs/phone-app-use.md.
//
// Auth: the iPhone app's signed device token (its "Log app use" intent), a
// signed-in session (the app's own web view, the setup panel on Time), or
// for Shortcuts the same bearer token as location ingest
// (LOCATION_WEBHOOK_SECRET), which resolves to the owner.
//
//   curl -X POST https://<host>/api/phone/app-use \
//     -H "Authorization: Bearer $LOCATION_WEBHOOK_SECRET" \
//     -H "Content-Type: application/json" \
//     -d '{"app":"Instagram","action":"opened"}'
//
// An "opened" reply also carries `pause` (bounce to /app/pause first) and
// `nudges` (local notifications to schedule) for watched apps.
//
// GET (session only) returns the setup panel's summary: recent signals and
// today's minutes per app.

import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { z } from "zod";
import { bearerMatches } from "@/lib/bearer";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { deviceTokenFromHeader } from "@/lib/device-token";
import { resolveOwnerUserId } from "@/lib/owner";
import { ensureOwnerZone } from "@/lib/owner-zone";
import { getViewerContext } from "@/lib/viewer-context";
import { recordAppUse, replyToAppOpen, summarizeAppUse } from "@/lib/services/phone";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // Optional for "closed": one shared "Is Closed" automation can cover every app.
  app: z.string().max(200).nullish(),
  action: z.enum(["opened", "closed"]),
  at: z.string().datetime({ offset: true }).optional(),
});

type Resolved = { userId: string } | { error: string; status: number };

/** Shortcuts only shows a generic error, so say in the logs why a signal was turned down. */
function reject(error: string, status: number, via: string, extra: Record<string, unknown> = {}) {
  logger.warn({ route: "phone/app-use", status, via, error, ...extra }, "app-use signal rejected");
  return NextResponse.json({ error }, { status });
}

function authVia(request: Request): string {
  const authorization = request.headers.get("authorization");
  if (deviceTokenFromHeader(authorization)) return "device";
  return authorization ? "bearer" : "session";
}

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
    if (userId) await ensureOwnerZone(userId);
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
  const via = authVia(request);
  const resolved = await resolveUser(request);
  if ("error" in resolved) return reject(resolved.error, resolved.status, via);
  const raw = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return reject("Invalid request body.", 400, via, {
      keys: raw && typeof raw === "object" ? Object.keys(raw) : typeof raw,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  const app = parsed.data.app?.trim() || null;
  if (parsed.data.action === "opened" && !app) {
    return reject(
      "Say which app was opened: fill in App on the Log app use action (for example Instagram).",
      400,
      via,
    );
  }
  const now = new Date();
  const at = parsed.data.at ? new Date(parsed.data.at) : now;
  const result = await recordAppUse(resolved.userId, { app, action: parsed.data.action, at }, now);
  if (!result.ok) return reject("Too many app signals this hour.", 429, via);
  if (parsed.data.action === "opened" && app) {
    // Watched apps: the iPhone app schedules these notifications ("10 min on
    // Instagram", cancelled by the next "closed") and may show the pause
    // screen first. See src/lib/phone-nudges.ts.
    const reply = await replyToAppOpen(resolved.userId, app, at, now);
    return NextResponse.json({ ok: true, ...reply }, { status: 201 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function GET() {
  const context = await getViewerContext();
  if (!context) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (context.role === "partner") return NextResponse.json({ error: "Owner only." }, { status: 403 });
  return NextResponse.json(await summarizeAppUse(context.effectiveUserId));
}
