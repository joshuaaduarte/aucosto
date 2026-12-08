// The Share button's endpoint (iPhone share extension). Device token or
// session; the owner's personal tools only.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { saveShared } from "@/lib/device-share";

export const dynamic = "force-dynamic";

const text = z.string().trim().min(1).max(8000);
const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("task"), text }),
  z.object({ kind: z.literal("note"), text }),
  z.object({ kind: z.literal("person"), text, person: z.string().trim().min(1).max(200) }),
]);

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) {
    return NextResponse.json({ ok: false, error: "Sharing saves to the main account's tools." }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid body." }, { status: 400 });
  try {
    const result = await saveShared(viewer.effectiveUserId, parsed.data);
    for (const path of ["/app", "/app/do", "/app/rolodex", "/app/reflect"]) revalidatePath(path);
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  } catch (error) {
    console.error("[device/share] failed", error);
    return NextResponse.json({ ok: false, error: "That didn't save." }, { status: 500 });
  }
}
