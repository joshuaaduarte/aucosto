// Phone contacts → Rolodex (build 5). New people are added; people already
// there only get missing emails, phones or a birthday. Nothing is overwritten
// or deleted. `dryRun` answers with the counts first.

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isOwnerViewer, resolveDeviceViewer } from "@/lib/device-auth";
import { importPeople, listPersonMatchKeys } from "@/lib/services/rolodex";
import { planContactImport } from "@/lib/phone-sync";

export const dynamic = "force-dynamic";

const contact = z.object({
  id: z.string().max(200),
  givenName: z.string().max(200).nullish(),
  familyName: z.string().max(200).nullish(),
  nickname: z.string().max(200).nullish(),
  organization: z.string().max(200).nullish(),
  emails: z.array(z.string().max(320)).max(20).optional(),
  phones: z.array(z.string().max(60)).max(20).optional(),
  birthday: z.string().max(20).nullish(),
});
const bodySchema = z.object({
  contacts: z.array(contact).max(3000),
  dryRun: z.boolean().default(false),
});

export async function POST(request: Request) {
  const viewer = await resolveDeviceViewer(request);
  if (!viewer) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isOwnerViewer(viewer)) return NextResponse.json({ error: "People are the main account's." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  try {
    const userId = viewer.effectiveUserId;
    const plan = planContactImport(parsed.data.contacts, await listPersonMatchKeys(userId));
    const counts = { create: plan.create.length, update: plan.update.length, unchanged: plan.unchanged, skipped: plan.skipped };
    if (parsed.data.dryRun) return NextResponse.json({ dryRun: true, ...counts });
    const result = await importPeople(userId, plan);
    revalidatePath("/app/rolodex");
    return NextResponse.json({ dryRun: false, ...counts, ...result });
  } catch (error) {
    console.error("[device/contacts] failed", error);
    return NextResponse.json({ error: "Contacts import failed." }, { status: 500 });
  }
}
