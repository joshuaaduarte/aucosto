// The iPhone's catch-up: motion history plus arrivals and departures at the
// places saved on the phone (by name; coordinates stay there). Called by the
// app's native side when iOS wakes it for a place crossing, with the device
// token, and by the web view on open with the session. Owner only. Returns
// what changed (one line each, for a quiet notification) and a fresh "today"
// so the widgets redraw. Rules: src/lib/place-timers.ts.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { loadDeviceToday } from "@/lib/device-today";
import { applyPhoneSync } from "@/lib/place-timers";

export const dynamic = "force-dynamic";

const isoDate = z.string().datetime({ offset: true });

const bodySchema = z.object({
  segments: z
    .array(
      z.object({
        activity: z.enum(["automotive", "cycling", "running", "walking", "stationary", "unknown"]),
        start: isoDate,
        end: isoDate,
        confidence: z.number().int().min(0).max(2),
      }),
    )
    .max(5000)
    .default([]),
  crossings: z
    .array(
      z.object({
        place: z.string().trim().min(1).max(60),
        kind: z.enum(["arrive", "leave"]),
        at: isoDate,
        starts: z
          .object({
            label: z.string().trim().min(1).max(120),
            category: z.string().trim().min(1).max(60).nullish(),
          })
          .nullish(),
      }),
    )
    .max(50)
    .default([]),
  places: z
    .array(
      z.object({
        place: z.string().trim().min(1).max(60),
        starts: z
          .object({
            label: z.string().trim().min(1).max(120),
            category: z.string().trim().min(1).max(60).nullish(),
          })
          .nullish(),
      }),
    )
    .max(20)
    .default([]),
});

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "Not available." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const result = await applyPhoneSync(viewer.effectiveUserId, {
      segments: parsed.data.segments.map((segment) => ({
        activity: segment.activity,
        start: new Date(segment.start),
        end: new Date(segment.end),
        confidence: segment.confidence,
      })),
      crossings: parsed.data.crossings.map((crossing) => ({
        place: crossing.place,
        kind: crossing.kind,
        at: new Date(crossing.at),
        starts: crossing.starts ? { label: crossing.starts.label, category: crossing.starts.category ?? null } : null,
      })),
      places: parsed.data.places.map((item) => ({
        place: item.place,
        starts: item.starts ? { label: item.starts.label, category: item.starts.category ?? null } : null,
      })),
    });
    if (result.newTrips > 0 || result.crossings > 0 || result.started) {
      for (const path of ["/app", "/app/time", "/app/calendar"]) revalidatePath(path);
    }
    const today = await loadDeviceToday(viewer);
    return NextResponse.json({ ok: true, ...result, today });
  } catch (error) {
    console.error("[device/motion] failed", error);
    return NextResponse.json({ ok: false, error: "Couldn't sync." }, { status: 500 });
  }
}
