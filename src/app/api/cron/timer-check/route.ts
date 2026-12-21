// "Running long" timer check. Sends one push per running timer once it passes
// its check time (planned length + 15 min, or a quarter past the usual length
// once there are 8+ real sessions; else 4 hours), and stops a timer that is an
// hour past that with no answer (src/lib/timer-autostop.ts). Idempotent: safe
// to call as often as you like.
//
// Driven by the `timer-check` entry under `schedules` in vercel.json (every
// 15 minutes from about 5 AM to midnight Pacific; Vercel sends CRON_SECRET as
// the Bearer token, as it does for crons). It also runs at the end of every
// /api/cron/nudges call as a backstop. The old GitHub Actions schedule was
// dropped: GitHub ran it two or three times a day, not every 10 minutes.
//
// Authenticated with CRON_SECRET (`Authorization: Bearer <CRON_SECRET>`).

import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/bearer";
import { ensureOwnerZone } from "@/lib/owner-zone";
import { runTimerChecks } from "@/lib/timer-overrun";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  await ensureOwnerZone();
  const result = await runTimerChecks(new Date());
  if (result.stopped > 0 || result.sent > 0) console.log("[cron/timer-check]", result);
  return NextResponse.json({ ok: true, ...result });
}
