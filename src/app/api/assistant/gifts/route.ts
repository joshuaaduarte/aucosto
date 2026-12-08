import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantGifts } from "@/lib/assistant-people";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Gift lists per occasion with budgets and what's bought (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await fetchAssistantGifts(authed.userId));
}
