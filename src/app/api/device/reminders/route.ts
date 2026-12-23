// The phone's "Aucosto" Reminders list (Siri, Watch, CarPlay) into the Do
// List. The app posts that list only; the answer says which reminders to tick
// off on the phone.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { syncPhoneReminders } from "@/lib/services/phone-reminders";

export const dynamic = "force-dynamic";

const reminder = z.object({
  id: z.string().min(1).max(200),
  title: z.string().max(500),
  notes: z.string().max(4000).nullish(),
  completed: z.boolean(),
  repeats: z.boolean(),
  alerts: z.boolean(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
});
const bodySchema = z.object({ reminders: z.array(reminder).max(400) });

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "Tasks are the main account's." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const result = await syncPhoneReminders(viewer.effectiveUserId, parsed.data.reminders);
    if (result.created + result.finished > 0) for (const path of ["/app", "/app/do"]) revalidatePath(path);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[device/reminders] failed", error);
    return NextResponse.json({ error: "Reminders sync failed." }, { status: 500 });
  }
}
