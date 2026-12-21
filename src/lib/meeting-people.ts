// When a meeting from a linked or phone calendar is confirmed ("Did these
// happen?" → Yes), the people in it get an interaction in the Rolodex:
// "Meeting: <title>". Matching is by email, then by full name; nobody new is
// created from an attendee list. Never throws: a confirmation must not fail
// because the Rolodex did.
//
// A cross-tool orchestrator: composes services only.

import "server-only";
import { addInteraction, getInteractionForSource, listPersonMatchKeys } from "@/lib/services/rolodex";
import { matchAttendee, parseAttendees } from "@/lib/phone-sync";

export async function logMeetingWithPeople(
  userId: string,
  meeting: { id: string; title: string; notes: string | null; startsAt: Date },
): Promise<string[]> {
  try {
    const attendees = parseAttendees(meeting.notes);
    if (attendees.length === 0) return [];
    const people = (await listPersonMatchKeys(userId)).filter((person) => !person.hidden);
    if (people.length === 0) return [];
    const names: string[] = [];
    const done = new Set<string>();
    for (const attendee of attendees) {
      const person = matchAttendee(attendee, people);
      if (!person || done.has(person.id)) continue;
      done.add(person.id);
      const existing = await getInteractionForSource(userId, person.id, "calendar", meeting.id);
      if (!existing) {
        await addInteraction(userId, person.id, {
          title: `Meeting: ${meeting.title}`,
          occurredAt: meeting.startsAt.toISOString(),
          sourceTool: "calendar",
          sourceRecordId: meeting.id,
        });
      }
      names.push(person.displayName);
    }
    return names;
  } catch (error) {
    console.error("[meeting-people] failed", error);
    return [];
  }
}
