// Assistant action executor — keep-in-touch cadences and gift lists.

import "server-only";
import { setKeepInTouch } from "@/lib/services/rolodex-reminders";
import { addGift, getGift, listGifts, updateGift } from "@/lib/services/rolodex-gifts";
import { cadenceLabel } from "@/lib/rolodex-reminders";
import { occasionKey } from "@/lib/rolodex-gifts";
import { relinkPeople, type RelinkResult } from "@/lib/people-linking";
import { joinNames } from "@/lib/person-names";
import { AddGiftToListInput, RelinkPeopleInput, SetKeepInTouchInput, UpdateGiftInput } from "./schemas";
import { err, errAmbiguous, personResolutionError, resolvePersonByName, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
}

export async function previewSetKeepInTouch(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetKeepInTouchInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const resolved = await resolvePersonByName(userId, parsed.data.personName);
  if (!resolved.found) {
    return errAmbiguous(
      personResolutionError(parsed.data.personName, resolved.candidates, resolved.suggestion),
      resolved.candidates,
    );
  }
  const person = resolved.match;
  return {
    ok: true,
    previewText: parsed.data.days
      ? `Keep in touch with "${person.name}": ${cadenceLabel(parsed.data.days).toLowerCase()}`
      : `Stop keep-in-touch reminders for "${person.name}"`,
    normalizedInput: { ...parsed.data, personId: person.id, personName: person.name },
    warnings: [],
  };
}

export async function executeSetKeepInTouch(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const days = typeof n.days === "number" ? n.days : null;
  await setKeepInTouch(userId, String(n.personId), days, String(n.personName));
  return {
    ok: true,
    recordId: String(n.personId),
    recordType: "RolodexPerson",
    summary: days
      ? `Keep in touch with "${n.personName}" ${cadenceLabel(days).toLowerCase()}`
      : `Turned off keep-in-touch for "${n.personName}"`,
  };
}

export async function previewAddGiftToList(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = AddGiftToListInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const resolved = await resolvePersonByName(userId, parsed.data.personName);
  if (!resolved.found) {
    return errAmbiguous(
      personResolutionError(parsed.data.personName, resolved.candidates, resolved.suggestion),
      resolved.candidates,
    );
  }
  const person = resolved.match;
  const warnings: string[] = [];
  const gifts = await listGifts(userId);
  const key = occasionKey(parsed.data.occasion);
  if (!gifts.some((gift) => gift.occasionKey === key)) {
    warnings.push(`No list called "${parsed.data.occasion}" yet; this starts a new one.`);
  }
  if (
    gifts.some(
      (gift) =>
        gift.occasionKey === key &&
        gift.personId === person.id &&
        gift.idea.toLowerCase() === parsed.data.idea.toLowerCase(),
    )
  ) {
    warnings.push(`"${parsed.data.idea}" is already on that list for "${person.name}".`);
  }
  return {
    ok: true,
    previewText: `Gift list "${parsed.data.occasion}": ${parsed.data.idea} for "${person.name}"${
      parsed.data.priceCents ? ` (${dollars(parsed.data.priceCents)})` : ""
    }`,
    normalizedInput: { ...parsed.data, personId: person.id, personName: person.name },
    warnings,
  };
}

export async function executeAddGiftToList(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const id = await addGift(userId, {
    occasion: String(n.occasion),
    personId: String(n.personId),
    personName: String(n.personName),
    idea: String(n.idea),
    priceCents: typeof n.priceCents === "number" ? n.priceCents : null,
  });
  return {
    ok: true,
    recordId: id,
    recordType: "Gift",
    summary: `Added "${n.idea}" for "${n.personName}" to ${n.occasion}`,
  };
}

export async function previewUpdateGift(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = UpdateGiftInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { giftId, ...patch } = parsed.data;
  if (patch.status === undefined && patch.priceCents === undefined && patch.idea === undefined) {
    return err("No changes specified");
  }
  const gift = await getGift(userId, giftId);
  if (!gift) return err(`No gift with id "${giftId}". List them with /api/assistant/gifts.`);
  const parts: string[] = [];
  if (patch.status) parts.push(patch.status === "bought" ? "mark bought" : "back to idea");
  if (patch.priceCents !== undefined) parts.push(patch.priceCents ? `price ${dollars(patch.priceCents)}` : "clear price");
  if (patch.idea) parts.push(`rename to "${patch.idea}"`);
  return {
    ok: true,
    previewText: `${gift.idea} for "${gift.personName}" (${gift.occasion}): ${parts.join(", ")}`,
    normalizedInput: { ...parsed.data, personName: gift.personName, occasion: gift.occasion },
    warnings:
      patch.status === "bought"
        ? ["Marking bought doesn't log the money. Use suggest_purchase so a person approves it in Money."]
        : [],
  };
}

export async function executeUpdateGift(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const updated = await updateGift(userId, String(n.giftId), {
    ...(n.status === "idea" || n.status === "bought" ? { status: n.status } : {}),
    ...(n.priceCents !== undefined ? { priceCents: typeof n.priceCents === "number" ? n.priceCents : null } : {}),
    ...(typeof n.idea === "string" ? { idea: n.idea } : {}),
  });
  return {
    ok: true,
    recordId: updated.id,
    recordType: "Gift",
    summary: `Updated "${updated.idea}" for "${updated.personName}" (${updated.status})`,
  };
}

// ── Catch-up: relink_people ───────────────────────────────────────────────

function relinkSummary(result: RelinkResult): string {
  const scanned = `${result.scanned.timeEntries} time entries, ${result.scanned.blocks} done blocks and ${result.scanned.tasks} completed tasks from the last ${result.days} days`;
  const verb = result.preview ? "Would link" : "Linked";
  const people = result.links > 0
    ? `${verb} ${result.links} ${result.links === 1 ? "contact" : "contacts"} with ${joinNames(result.people.slice(0, 8))}${result.people.length > 8 ? ` and ${result.people.length - 8} more` : ""}.`
    : `Nobody new to link.`;
  const mentions = result.mentionsResolved > 0
    ? ` ${result.preview ? "Would match" : "Matched"} ${result.mentionsResolved} old @${result.mentionsResolved === 1 ? "mention" : "mentions"} (${joinNames(result.mentionNames)}).`
    : "";
  return `Scanned ${scanned}. ${people}${mentions}`;
}

export async function previewRelinkPeople(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = RelinkPeopleInput.safeParse(raw ?? {});
  if (!parsed.success) return zodErr(parsed.error);
  const result = await relinkPeople(userId, { days: parsed.data.days, dryRun: true });
  return {
    ok: true,
    previewText: relinkSummary(result),
    normalizedInput: { days: parsed.data.days, preview: parsed.data.preview },
    warnings: [],
  };
}

export async function executeRelinkPeople(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const days = typeof n.days === "number" ? n.days : 30;
  const result = await relinkPeople(userId, { days, dryRun: n.preview === true });
  return {
    ok: true,
    recordId: null,
    recordType: "RolodexInteraction",
    summary: relinkSummary(result),
    details: result,
  };
}
