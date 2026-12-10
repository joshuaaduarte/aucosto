// One day of Apple Health as the iPhone app sent it: last night's sleep (bed,
// wake, minutes asleep), steps, exercise minutes, workouts and mindful
// sessions, and when the phone last synced. Lets an agent that logs the day
// use the phone's readings instead of asking. Read-only.

import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { loadHealthDay } from "@/lib/health-confirmations";
import { dayKey } from "@/lib/reflect";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const date = new URL(req.url).searchParams.get("date") ?? dayKey(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD." }, { status: 400 });
  }
  return NextResponse.json(await loadHealthDay(authed.userId, date));
}
