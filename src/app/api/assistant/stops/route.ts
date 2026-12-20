// Where the owner stopped on one day, for agents: name (or best guess), how
// sure, times, and whether it's logged. No coordinates, no addresses, and no
// card-charge reasons. Read-only: answers are the person's to give.
// GET /api/assistant/stops?date=YYYY-MM-DD (default today).

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { loadDayRecap } from "@/lib/day-recap";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const asked = new URL(req.url).searchParams.get("date");
  const day = asked ? new Date(`${asked}T12:00:00`) : new Date();
  if ((asked && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) || Number.isNaN(day.getTime())) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  const recap = await loadDayRecap({ userId: authed.userId, financeUserId: null }, day);
  return NextResponse.json({
    date: day.toLocaleDateString("en-CA"),
    summary: recap.summary,
    stops: recap.stops.map((stop) => ({
      id: stop.id,
      name: stop.status === "logged" ? stop.title : (stop.guess.name ?? null),
      guess: stop.status === "ask" || stop.status === "here",
      confidence: stop.guess.confidence,
      activity: stop.as ?? stop.guess.activity?.label ?? null,
      status: stop.status,
      arrivedAt: stop.arrivedAt.toISOString(),
      leftAt: stop.endsAt?.toISOString() ?? null,
      leftAtEstimated: stop.endEstimated,
      minutes: stop.minutes,
    })),
  });
}
