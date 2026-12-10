// Drives and walks the iPhone saw since the start of yesterday that aren't
// logged as time yet (src/lib/motion-confirmations.ts). Lets an agent that
// logs the day from messages use the phone's real times instead of guesses,
// and see what's already on offer in "Did these happen?". Read-only.

import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { loadMotionOverview, loadPendingTrips } from "@/lib/motion-confirmations";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const [trips, overview] = await Promise.all([
    loadPendingTrips(authed.userId, now, { limit: 40 }),
    loadMotionOverview(authed.userId, now).catch(() => ({ lastSync: null, seen: [] })),
  ]);
  return NextResponse.json({
    // When the phone last sent its motion history and what was in it, and
    // every trip seen since the start of yesterday, answered or not.
    lastSync: overview.lastSync,
    seen: overview.seen,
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
