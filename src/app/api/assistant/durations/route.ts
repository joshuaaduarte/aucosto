import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantDurations } from "@/lib/assistant-lists";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** How long things really take, with the data minimums (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await fetchAssistantDurations(authed.userId));
}
