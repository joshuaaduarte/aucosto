// What Aucosto's advice rests on, for agents: quote these (and how strong they
// are) instead of recalling a study. GET /api/assistant/research?id=steps for
// one entry. The list lives in src/lib/research.ts.

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { ADVICE, BASIS_MEANING } from "@/lib/research";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const advice = id ? ADVICE.filter((entry) => entry.id === id) : ADVICE;
  if (id && advice.length === 0) return NextResponse.json({ error: `No advice called ${id}` }, { status: 404 });
  return NextResponse.json({ basis: BASIS_MEANING, advice });
}
