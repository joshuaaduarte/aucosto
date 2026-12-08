// Drives and walks from the iPhone app (docs/ios-app.md, "Drives and walks").
// The app reads the phone's motion history (Core Motion keeps about a week)
// and posts the last few days here as activity segments, with the signed-in
// person's session cookie. Trips become rows in "Did these happen?"; nothing
// is logged until a tap, and raw segments are never stored.
//
// Body: { segments: [{ activity, start, end, confidence }] }.
// Rules: src/lib/motion-trips.ts; writes: src/lib/motion-confirmations.ts.

import { NextResponse } from "next/server";
import { z } from "zod";
import { applyAppMotionSync } from "@/lib/motion-confirmations";
import { getViewerContext } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const iso = z.string().datetime({ offset: true });
const bodySchema = z.object({
  segments: z
    .array(
      z.object({
        activity: z.enum(["automotive", "cycling", "running", "walking", "stationary", "unknown"]),
        start: iso,
        end: iso,
        confidence: z.number().int().min(0).max(2),
      }),
    )
    .max(5000)
    .default([]),
});

export async function POST(request: Request) {
  const viewer = await getViewerContext();
  if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  // Time tracking is a personal tool; a household partner doesn't have it.
  if (viewer.role === "partner") {
    return NextResponse.json({ error: "Drive and walk detection is for personal tools." }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });

  const result = await applyAppMotionSync(
    viewer.effectiveUserId,
    parsed.data.segments.map((segment) => ({
      activity: segment.activity,
      start: new Date(segment.start),
      end: new Date(segment.end),
      confidence: segment.confidence,
    })),
  );
  return NextResponse.json({ ok: true, ...result });
}
