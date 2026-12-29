// Watch and read, for agents curating the list: what's on it, what was
// finished and what was hidden (hidden = not his taste). Add with add_pick.

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { PICK_TOPICS } from "@/lib/better-picks";
import { listPicks } from "@/lib/services/better-picks";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ topics: PICK_TOPICS, picks: await listPicks(authed.userId) });
}
