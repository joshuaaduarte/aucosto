// "Share to Aucosto" from any app on the iPhone (build 5): a link, a message
// or some text becomes a task, a line in the Rolodex about someone, or a note
// added to today's reflection (appended, never replacing what's there).
//
// A cross-tool orchestrator: composes services only.

import "server-only";
import { createDoItem } from "@/lib/services/do";
import { addInteraction, createPerson, listPersonMatchKeys } from "@/lib/services/rolodex";
import { getReflection } from "@/lib/services/reflect";
import { executeAddReflection } from "@/lib/assistant-action-executor/reflect";
import { normalizeName, splitShared } from "@/lib/phone-sync";
import { dayKey } from "@/lib/reflect";
import type { DeviceActionResult } from "@/lib/device-actions";

export type ShareInput =
  | { kind: "task"; text: string }
  | { kind: "note"; text: string }
  | { kind: "person"; text: string; person: string };

export async function saveShared(userId: string, input: ShareInput): Promise<DeviceActionResult> {
  const text = input.text.trim();
  if (!text) return { ok: false, error: "Nothing to save." };
  if (input.kind === "task") {
    const { title, rest } = splitShared(text);
    await createDoItem(userId, { title, notes: rest, lane: "next" });
    return { ok: true, message: `Added "${title}" to your Do List.` };
  }
  if (input.kind === "note") {
    const existing = await getReflection(userId, dayKey(new Date()));
    const note = existing?.freeNotes?.trim() ? `${existing.freeNotes.trim()}\n\n${text}` : text;
    await executeAddReflection(userId, { note });
    return { ok: true, message: "Added to today's note." };
  }
  const wanted = normalizeName(input.person);
  if (!wanted) return { ok: false, error: "Who is it about?" };
  const people = (await listPersonMatchKeys(userId)).filter((person) => !person.hidden);
  const exact = people.filter(
    (person) =>
      normalizeName(person.displayName) === wanted ||
      person.aliases.some((alias) => normalizeName(alias) === wanted) ||
      normalizeName(`${person.firstName ?? ""} ${person.lastName ?? ""}`) === wanted,
  );
  const loose = exact.length > 0 ? exact : people.filter((person) => normalizeName(person.displayName).startsWith(wanted));
  if (loose.length > 1) {
    return { ok: false, error: `More than one person matches "${input.person}". Use the full name.` };
  }
  const personId = loose[0]?.id ?? (await createPerson(userId, { displayName: input.person.trim() }));
  const name = loose[0]?.displayName ?? input.person.trim();
  const { title, rest } = splitShared(text);
  await addInteraction(userId, personId, { title, body: rest, sourceTool: "share" });
  return { ok: true, message: `Saved to ${name}.` };
}
