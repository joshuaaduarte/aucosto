// The iPhone app's other buttons: tick a task, habit or Home list item in a
// widget; answer a notification ("15 more minutes", "Yes, log them", "Use my
// usual day"). Device token or session. Returns the result and a fresh
// "today" for the widgets.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveDeviceViewer } from "@/lib/device-auth";
import {
  answerConfirmations,
  completeTask,
  draftTomorrow,
  logHabit,
  setHomeItem,
  snoozeOverrun,
  type DeviceActionResult,
} from "@/lib/device-actions";
import { loadDeviceToday } from "@/lib/device-today";
import type { ViewerContext } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const id = z.string().min(1).max(200);

const bodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("task_done"), id }),
  z.object({ type: z.literal("habit_done"), id }),
  z.object({ type: z.literal("home_item"), id, checked: z.boolean() }),
  z.object({ type: z.literal("snooze"), entryId: id, minutes: z.number().int().min(5).max(120).default(15) }),
  z.object({
    type: z.literal("confirm"),
    // Comma-separated (as notifications carry it) or a list.
    ids: z.union([z.array(id).max(30), z.string().max(6000)]),
    yes: z.boolean(),
  }),
  z.object({ type: z.literal("draft_tomorrow") }),
]);

type Body = z.infer<typeof bodySchema>;

function run(viewer: ViewerContext, body: Body): Promise<DeviceActionResult> {
  switch (body.type) {
    case "task_done":
      return completeTask(viewer, body.id);
    case "habit_done":
      return logHabit(viewer, body.id);
    case "home_item":
      return setHomeItem(viewer, body.id, body.checked);
    case "snooze":
      return snoozeOverrun(viewer, { entryId: body.entryId, minutes: body.minutes });
    case "confirm": {
      const ids = Array.isArray(body.ids)
        ? body.ids
        : body.ids.split(",").map((value) => value.trim()).filter(Boolean);
      return answerConfirmations(viewer, { ids, yes: body.yes });
    }
    case "draft_tomorrow":
      return draftTomorrow(viewer);
  }
}

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const result = await run(viewer, parsed.data);
    for (const path of ["/app", "/app/do", "/app/habits", "/app/home", "/app/time", "/app/calendar"]) {
      revalidatePath(path);
    }
    const today = await loadDeviceToday(viewer);
    return NextResponse.json({ ...result, today }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    console.error("[device/action] failed", error);
    return NextResponse.json({ ok: false, error: "That didn't work." }, { status: 500 });
  }
}
