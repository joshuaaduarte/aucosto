import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantLiveDay } from "@/lib/assistant-lists";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The rest of today as forecast from tracked time (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await fetchAssistantLiveDay(authed.userId));
}
