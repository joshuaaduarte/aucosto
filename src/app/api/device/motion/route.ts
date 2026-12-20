// The iPhone's catch-up: motion history plus arrivals and departures at the
// places saved on the phone. Also trades saved places both ways (rules in
// src/lib/places-sync.ts). Called by the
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
import { syncPhonePlaces } from "@/lib/services/places";
import { recordPhoneStops } from "@/lib/services/stops";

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
  // The phone's saved places with where they are (app builds with the
  // Places map). Absent on older builds, which never adopt or receive places.
  savedPlaces: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(64),
        name: z.string().trim().min(1).max(60),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        radius: z.number().min(1).max(5000),
        startsLabel: z.string().trim().max(120).nullish(),
        startsCategory: z.string().trim().max(60).nullish(),
        changedAt: isoDate.nullish(),
      }),
    )
    .max(20)
    .optional(),
  // Every stay iOS noticed, saved place or not, with the businesses Apple
  // Maps knows nearby. Sent only when "Your day" is on for this phone.
  stops: z
    .array(
      z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        arrivedAt: isoDate,
        departedAt: isoDate.nullish(),
        area: z.string().trim().max(120).nullish(),
        nearby: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(100),
              category: z.string().trim().max(60).nullish(),
              meters: z.number().min(0).max(2000),
            }),
          )
          .max(25)
          .default([]),
      }),
    )
    .max(500)
    .default([]),
  removedPlaces: z
    .array(z.object({ id: z.string().trim().min(1).max(64), at: isoDate }))
    .max(100)
    .default([]),
});

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "Not available." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const stops = await recordPhoneStops(
      viewer.effectiveUserId,
      parsed.data.stops.map((stop) => ({
        latitude: stop.latitude,
        longitude: stop.longitude,
        arrivedAt: new Date(stop.arrivedAt),
        departedAt: stop.departedAt ? new Date(stop.departedAt) : null,
        area: stop.area || null,
        candidates: stop.nearby.map((item) => ({ name: item.name, category: item.category || null, meters: item.meters })),
      })),
    ).catch((error) => {
      // Stops are extra: they must never hold up timers and drives.
      console.error("[device/motion] stops failed", error);
      return 0;
    });
    if (stops > 0) for (const path of ["/app", "/app/day"]) revalidatePath(path);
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
    const savedPlaces = parsed.data.savedPlaces
      ? await syncPhonePlaces(viewer.effectiveUserId, {
          phone: parsed.data.savedPlaces.map((place) => ({
            id: place.id,
            name: place.name,
            latitude: place.latitude,
            longitude: place.longitude,
            radius: place.radius,
            startsLabel: place.startsLabel || null,
            startsCategory: place.startsCategory || null,
            changedAt: place.changedAt ? new Date(place.changedAt) : null,
          })),
          removed: parsed.data.removedPlaces.map((item) => ({ id: item.id, at: new Date(item.at) })),
        })
      : undefined;
    const today = await loadDeviceToday(viewer);
    return NextResponse.json({ ok: true, ...result, today, ...(savedPlaces ? { savedPlaces } : {}) });
  } catch (error) {
    console.error("[device/motion] failed", error);
    return NextResponse.json({ ok: false, error: "Couldn't sync." }, { status: 500 });
  }
}
