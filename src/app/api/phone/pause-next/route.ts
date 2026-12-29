// "Is a pause waiting for me?" The iPhone app's web page asks on every return
// (src/app/app/_components/pause-watcher.tsx), so opening Instagram always
// ends on Instagram's pause even when the app's own page load was lost.
// Session-authed, owner only, never cached.

import { NextResponse } from "next/server";
import { getPendingPause } from "@/lib/services/phone";
import { getViewerContext } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const context = await getViewerContext();
  if (!context) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers: NO_STORE });
  if (context.role === "partner") return NextResponse.json({ pause: null }, { headers: NO_STORE });
  return NextResponse.json({ pause: await getPendingPause(context.effectiveUserId) }, { headers: NO_STORE });
}
