// One day's time entries, as logged (read-only). Lets an agent that logs the
// day from messages see what is already there before adding to it: timers,
// taps, and what the iPhone filled in by itself (`fromPhone`, times est.),
// so it corrects those instead of logging the same thing twice.
//
// GET /api/assistant/time-entries?date=YYYY-MM-DD (defaults to today, server-local).

import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { MOTION_NOTE } from "@/lib/motion-trips";
import { listEntriesBetween } from "@/lib/services/time";
import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query params", details: parsed.error.issues }, { status: 400 });
  }
  const from = parsed.data.date ? new Date(`${parsed.data.date}T00:00:00`) : new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);

  const entries = await listEntriesBetween(authed.userId, { from, to });
  return NextResponse.json({
    date: from.toLocaleDateString("en-CA"),
    entries: entries.map((entry) => ({
      id: entry.id,
      label: entry.label,
      category: entry.category,
      startedAt: entry.startedAt.toISOString(),
      endedAt: entry.endedAt ? entry.endedAt.toISOString() : null,
      running: !entry.endedAt,
      notes: entry.notes,
      calendarEventId: entry.calendarEventId ?? null,
      fromPhone: Boolean(entry.notes?.includes(MOTION_NOTE)),
    })),
  });
}
