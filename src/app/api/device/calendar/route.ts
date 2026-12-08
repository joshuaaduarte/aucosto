// Phone calendars both ways (build 3). The app posts the events on the
// phone's calendars for a window; Aucosto mirrors them (read-only) and answers
// with its own blocks for the app to keep in the phone's "Aucosto" calendar.
// DELETE forgets everything the phone sent.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { clearPhoneEvents, listPlanBlocksForPhone, syncPhoneEvents } from "@/lib/services/phone-calendar";
import { PHONE_SYNC_FUTURE_DAYS, PHONE_SYNC_PAST_DAYS } from "@/lib/phone-sync";

export const dynamic = "force-dynamic";

const DAY = 24 * 60 * 60 * 1000;
const PLAN_DAYS = 14;

const attendee = z.object({ name: z.string().max(200), email: z.string().max(320).nullish() });
const event = z.object({
  key: z.string().min(1).max(400),
  title: z.string().max(500),
  start: z.string().max(40),
  end: z.string().max(40),
  allDay: z.boolean().optional(),
  location: z.string().max(1000).nullish(),
  calendarTitle: z.string().max(200).nullish(),
  attendees: z.array(attendee).max(50).optional(),
  status: z.string().max(20).nullish(),
});
const bodySchema = z.object({
  from: z.string().max(40),
  to: z.string().max(40),
  events: z.array(event).max(1500),
  /** false = only send back the plan (calendar reading is off). */
  read: z.boolean().default(true),
});

function clampWindow(fromText: string, toText: string, now: Date) {
  const from = new Date(fromText);
  const to = new Date(toText);
  const minFrom = new Date(now.getTime() - PHONE_SYNC_PAST_DAYS * DAY - DAY);
  const maxTo = new Date(now.getTime() + PHONE_SYNC_FUTURE_DAYS * DAY + DAY);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return null;
  return { from: from < minFrom ? minFrom : from, to: to > maxTo ? maxTo : to };
}

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "Calendar is the main account's." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  const now = new Date();
  const window = clampWindow(parsed.data.from, parsed.data.to, now);
  if (!window) return NextResponse.json({ error: "Invalid window." }, { status: 400 });
  try {
    const userId = viewer.effectiveUserId;
    const synced = parsed.data.read ? await syncPhoneEvents(userId, parsed.data.events, window) : null;
    const planFrom = new Date(now);
    planFrom.setHours(0, 0, 0, 0);
    planFrom.setDate(planFrom.getDate() - 1);
    const planTo = new Date(planFrom.getTime() + (PLAN_DAYS + 1) * DAY);
    const blocks = await listPlanBlocksForPhone(userId, { from: planFrom, to: planTo });
    if (synced && synced.created + synced.updated + synced.removed > 0) {
      revalidatePath("/app");
      revalidatePath("/app/calendar");
    }
    return NextResponse.json({
      synced,
      plan: { from: planFrom.toISOString(), to: planTo.toISOString(), blocks },
    });
  } catch (error) {
    console.error("[device/calendar] failed", error);
    return NextResponse.json({ error: "Calendar sync failed." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "Calendar is the main account's." }, { status: 403 });
  const removed = await clearPhoneEvents(viewer.effectiveUserId);
  revalidatePath("/app/calendar");
  return NextResponse.json({ removed });
}
