// One day's time entries, as logged (read-only). Lets an agent that logs the
// day from messages see what is already there before adding to it: timers,
// taps, and what the iPhone filled in by itself (`fromPhone`, times est.),
// and what started a timer when it wasn't a tap in the app (`startedBy`:
// "arrival" at a saved place, "phone_button" on a widget or lock screen),
// so it corrects those instead of logging the same thing twice.
//
// GET /api/assistant/time-entries?date=YYYY-MM-DD (defaults to today, server-local).

import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { MOTION_NOTE } from "@/lib/motion-trips";
import { PLACE_AUTO_STARTED_EVENT } from "@/lib/motion-confirmations";
import { listEventsOfTypeSince } from "@/lib/services/events";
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

  // A timer running into this day can have started the day before.
  const since = new Date(from.getTime() - 24 * 60 * 60 * 1000);
  const [entries, arrivals, starts] = await Promise.all([
    listEntriesBetween(authed.userId, { from, to }),
    listEventsOfTypeSince(authed.userId, PLACE_AUTO_STARTED_EVENT, since).catch(() => []),
    listEventsOfTypeSince(authed.userId, "time.started", since, { limit: 1000 }).catch(() => []),
  ]);
  const startedBy = new Map<string, string>();
  for (const event of starts) {
    const source = (event.meta as { source?: unknown } | null)?.source;
    if (event.refId && typeof source === "string") startedBy.set(event.refId, source);
  }
  for (const event of arrivals) if (event.refId) startedBy.set(event.refId, "arrival");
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
      startedBy: startedBy.get(entry.id) ?? null,
      fromPhone: Boolean(entry.notes?.includes(MOTION_NOTE)),
    })),
  });
}
