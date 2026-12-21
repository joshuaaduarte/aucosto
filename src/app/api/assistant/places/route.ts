// Saved places for agents planning a day: name, address, notes (hours,
// schedules) and whether the iPhone watches it, plus estimated drive times
// between every pair (src/lib/places-travel.ts). No coordinates. Read-only;
// save with the save_place action.

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { getJobSwitch } from "@/lib/services/job-switch";
import { listSavedPlaces } from "@/lib/services/places";
import { driveTable } from "@/lib/places-travel";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [places, jobSwitch] = await Promise.all([
    listSavedPlaces(authed.userId),
    getJobSwitch(authed.userId),
  ]);
  return NextResponse.json({
    places: places.map((place) => ({
      id: place.id,
      name: place.name,
      address: place.address,
      notes: place.notes,
      watched: place.watch,
      startsLabel: place.startsLabel,
    })),
    // Estimates from straight-line distance (not live traffic), rounded up to
    // 5 minutes. A block that names no place counts as Home on the plan screen.
    drives: driveTable(places),
    // Which job "Work" means on a day: `from` until startDay, then `to`.
    jobSwitch,
  });
}
