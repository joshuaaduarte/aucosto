// "Today" for the iPhone app's widgets, offline screen and Live Activity:
// running timer, next block, Today tasks, focus habits, money pace, Home list.
// Device token or session. Shape: src/lib/device-today.ts.

import { NextResponse } from "next/server";
import { resolveDeviceViewer } from "@/lib/device-auth";
import { loadDeviceToday } from "@/lib/device-today";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const today = await loadDeviceToday(viewer);
  return NextResponse.json(today, { headers: { "cache-control": "no-store" } });
}
