// "Running long" timer check. Sends one push per running timer once it passes
// its check time (planned length + 15 min, or a quarter past the usual length
// once there are 8+ real sessions; else 4 hours). Idempotent: safe to call as
// often as you like: each timer gets at most one push.
//
// Vercel's Hobby plan only runs crons once a day, so this route is driven by
// .github/workflows/timer-check.yml (every 10 minutes, best effort; needs the
// CRON_SECRET repository secret) and also
// runs at the end of every /api/cron/nudges call as a backstop.
//
// Authenticated with CRON_SECRET (`Authorization: Bearer <CRON_SECRET>`).

import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { runTimerChecks } from "@/lib/timer-overrun";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const result = await runTimerChecks(new Date());
  return NextResponse.json({ ok: true, ...result });
}
