// "Has anything changed?" for open screens: returns the newest event marker
// across the viewer's data scopes. `_components/live-refresh.tsx` polls it and
// redraws the page when it moves — that is how a timer Claude starts through
// the assistant API appears on a phone that already has Aucosto open.
// Session-authed (the proxy matcher skips /api, so check here). Cheap: one
// indexed findFirst. Never cached.

import { NextResponse } from "next/server";
import { getViewerContext } from "@/lib/viewer-context";
import { latestEventMarker } from "@/lib/services/events";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const context = await getViewerContext();
  if (!context || context.accessRemoved) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  try {
    const marker = await latestEventMarker([
      context.effectiveUserId,
      context.financeUserId,
      context.homeUserId,
    ]);
    return NextResponse.json({ marker }, { headers: NO_STORE });
  } catch (error) {
    console.error("[live] marker read failed", error);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
