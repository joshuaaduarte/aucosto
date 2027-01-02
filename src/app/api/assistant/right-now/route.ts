import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantRightNow } from "@/lib/assistant-lists";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The tasks that fit this moment, with the reason for each (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await fetchAssistantRightNow(authed.userId));
}
