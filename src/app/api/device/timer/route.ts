// Start / Stop / Next from the iPhone's lock screen, Dynamic Island, Control
// Center, Action button, Siri and widgets. Device token or session. `at` is
// the time of a tap that was queued while offline. Returns the result and a
// fresh "today" so the widget redraws at once.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveDeviceViewer } from "@/lib/device-auth";
import { runTimerAction } from "@/lib/device-actions";
import { loadDeviceToday } from "@/lib/device-today";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  action: z.enum(["start", "stop", "next", "toggle"]),
  blockId: z.string().min(1).max(200).nullish(),
  label: z.string().trim().min(1).max(120).nullish(),
  at: z.string().datetime({ offset: true }).nullish(),
});

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const result = await runTimerAction(viewer, parsed.data);
    revalidatePath("/app");
    revalidatePath("/app/time");
    const today = await loadDeviceToday(viewer);
    return NextResponse.json({ ...result, today }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    console.error("[device/timer] failed", error);
    return NextResponse.json({ ok: false, error: "Couldn't change the timer." }, { status: 500 });
  }
}
