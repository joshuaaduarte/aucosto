import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantPerson, personQuerySchema } from "@/lib/assistant-people";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** One person's profile by ?id= or ?name= (exact display name): notes, gift ideas, interactions (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = personQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query params", details: parsed.error.issues }, { status: 400 });
  }
  const result = await fetchAssistantPerson(authed.userId, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, candidates: result.candidates ?? [] }, { status: 404 });
  }
  return NextResponse.json(result.person);
}
