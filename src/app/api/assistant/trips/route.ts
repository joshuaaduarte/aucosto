// Drives and walks the iPhone saw since the start of yesterday that aren't
// logged as time yet (src/lib/motion-confirmations.ts). Lets an agent that
// logs the day from messages use the phone's real times instead of guesses,
// and see what's already on offer in "Did these happen?". Read-only.

import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { loadPendingTrips } from "@/lib/motion-confirmations";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const trips = await loadPendingTrips(authed.userId, new Date(), { limit: 40 });
  return NextResponse.json({
    trips: trips.map((trip) => ({
      id: trip.id,
      kind: trip.kind,
      label: trip.label,
      category: trip.category,
      startsAt: trip.startsAt.toISOString(),
      endsAt: trip.endsAt.toISOString(),
      minutes: trip.minutes,
      estimated: true,
    })),
  });
}
