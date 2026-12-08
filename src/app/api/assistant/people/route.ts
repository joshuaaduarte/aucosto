import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { fetchAssistantPeople, peopleQuerySchema } from "@/lib/assistant-people";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The Rolodex: everyone, with birthdays, last contact and keep-in-touch (read only). */
export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = peopleQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query params", details: parsed.error.issues }, { status: 400 });
  }
  return NextResponse.json(await fetchAssistantPeople(authed.userId, parsed.data));
}
