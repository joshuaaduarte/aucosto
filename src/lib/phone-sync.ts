// Pure helpers for what the iPhone app sends from the phone itself:
// - phone calendars (EventKit) mirrored into CalendarItem like a linked feed,
//   read-only, with the people in each meeting kept on a "With:" line;
// - phone contacts matched to (or added as) Rolodex people;
// - meeting attendees matched to people when a meeting is confirmed.
// No DB here; services and routes call these.

/** Phone events are stored as a pseudo feed so every read-only rule for
 *  linked calendars applies to them too. */
export const PHONE_FEED_ID = "phone";
export const PHONE_FEED_NAME = "iPhone";
export const PHONE_SYNC_PAST_DAYS = 14;
export const PHONE_SYNC_FUTURE_DAYS = 60;
export const ATTENDEE_LINE_PREFIX = "With: ";

export type PhoneAttendee = { name: string; email?: string | null };

export type PhoneEvent = {
  key: string;
  title: string;
  start: string;
  end: string;
  allDay?: boolean;
  location?: string | null;
  calendarTitle?: string | null;
  attendees?: PhoneAttendee[];
  status?: string | null;
};

export type PhoneEventRow = {
  externalId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  location: string | null;
  notes: string | null;
  status: string;
};

export function phoneExternalId(key: string): string {
  return `phone:${key}`.slice(0, 480);
}

function attendeeLabel(attendee: PhoneAttendee): string {
  const name = attendee.name.trim();
  const email = attendee.email?.trim() ?? "";
  if (!name) return email;
  if (email && name !== email && !name.includes("@")) return `${name} <${email}>`;
  return name;
}

/** "With: Troy Smith <troy@x.com>, Ana" — or null when nobody else is invited. */
export function attendeeNotes(attendees: PhoneAttendee[] | undefined, calendarTitle?: string | null): string | null {
  const lines: string[] = [];
  const labels = (attendees ?? []).map(attendeeLabel).filter(Boolean).slice(0, 25);
  if (labels.length > 0) lines.push(`${ATTENDEE_LINE_PREFIX}${labels.join(", ")}`);
  if (calendarTitle?.trim()) lines.push(`Calendar: ${calendarTitle.trim()}`);
  return lines.length > 0 ? lines.join("\n") : null;
}

/** Read the "With:" line back into attendees. */
export function parseAttendees(notes: string | null | undefined): PhoneAttendee[] {
  if (!notes) return [];
  const line = notes.split("\n").find((value) => value.startsWith(ATTENDEE_LINE_PREFIX));
  if (!line) return [];
  return line
    .slice(ATTENDEE_LINE_PREFIX.length)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^(.*?)\s*<([^>]+)>$/);
      if (match) return { name: (match[1] ?? "").trim(), email: (match[2] ?? "").trim().toLowerCase() };
      if (part.includes("@")) return { name: part, email: part.toLowerCase() };
      return { name: part, email: null };
    });
}

function validDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function signature(title: string, startsAt: Date): string {
  return `${title.trim().toLowerCase()}|${startsAt.getTime()}`;
}

/**
 * Turn what the phone sent into rows to store. Drops events that a linked
 * iCal feed already shows (same title and start), cancelled events, events
 * with bad dates, and repeats of the same key.
 */
export function phoneEventRows(
  events: PhoneEvent[],
  alreadyLinked: Array<{ title: string; startsAt: Date }> = [],
): PhoneEventRow[] {
  const linked = new Set(alreadyLinked.map((item) => signature(item.title, item.startsAt)));
  const seen = new Set<string>();
  const rows: PhoneEventRow[] = [];
  for (const event of events) {
    const startsAt = validDate(event.start);
    const endsAt = validDate(event.end);
    if (!startsAt || !endsAt || endsAt < startsAt) continue;
    if (event.status === "cancelled") continue;
    const title = (event.title || "Busy").trim().slice(0, 300) || "Busy";
    if (linked.has(signature(title, startsAt))) continue;
    const externalId = phoneExternalId(event.key);
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    rows.push({
      externalId,
      title,
      startsAt,
      endsAt,
      allDay: Boolean(event.allDay),
      location: event.location?.trim() ? event.location.trim().slice(0, 500) : null,
      notes: attendeeNotes(event.attendees, event.calendarTitle),
      status: "confirmed",
    });
  }
  return rows;
}

// ── People ─────────────────────────────────────────────────────────────────

export type PersonKeys = {
  id: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  aliases: string[];
  emails: string[];
  phones: string[];
  birthday: string | null;
};

export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D+/g, "");
  return digits.length > 10 && digits.startsWith("1") ? digits.slice(-10) : digits;
}

function nameKeys(person: PersonKeys): string[] {
  const keys = [person.displayName, ...person.aliases];
  if (person.firstName && person.lastName) keys.push(`${person.firstName} ${person.lastName}`);
  return keys.map(normalizeName).filter(Boolean);
}

/** The person this attendee is: by email first, then by full name. Never
 *  guesses from a first name alone (too many people share one). */
export function matchAttendee(attendee: PhoneAttendee, people: PersonKeys[]): PersonKeys | null {
  const email = attendee.email?.trim().toLowerCase();
  if (email) {
    const byEmail = people.find((person) => person.emails.some((value) => value.toLowerCase() === email));
    if (byEmail) return byEmail;
  }
  const name = normalizeName(attendee.name.includes("@") ? "" : attendee.name);
  if (!name || !name.includes(" ")) return null;
  const matches = people.filter((person) => nameKeys(person).includes(name));
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export type PhoneContact = {
  id: string;
  givenName?: string | null;
  familyName?: string | null;
  nickname?: string | null;
  organization?: string | null;
  emails?: string[];
  phones?: string[];
  birthday?: string | null; // YYYY-MM-DD (year may be 1604 when unknown)
};

export type ContactImportPlan = {
  create: Array<{
    displayName: string;
    firstName: string | null;
    lastName: string | null;
    aliases: string[];
    organization: string | null;
    emails: string[];
    phones: string[];
    birthday: string | null;
  }>;
  update: Array<{ id: string; emails?: string[]; phones?: string[]; birthday?: string; organization?: string }>;
  unchanged: number;
  skipped: number;
};

function contactName(contact: PhoneContact): string {
  return [contact.givenName, contact.familyName].map((part) => part?.trim() ?? "").filter(Boolean).join(" ");
}

function birthdayIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  // Contacts without a birth year come through as year 1604; keep the day.
  return `${match[1]}-${match[2]}-${match[3]}T12:00:00.000Z`;
}

function cleanList(values: string[] | undefined, normalize: (value: string) => string, max = 5): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values ?? []) {
    const trimmed = value.trim();
    const key = normalize(trimmed);
    if (!trimmed || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Which phone contacts are new people and which fill gaps on people already
 * in the Rolodex. Existing details are never overwritten: only missing
 * emails, phones, a missing birthday or company are added.
 */
export function planContactImport(contacts: PhoneContact[], people: PersonKeys[]): ContactImportPlan {
  const plan: ContactImportPlan = { create: [], update: [], unchanged: 0, skipped: 0 };
  const createdNames = new Set<string>();
  for (const contact of contacts) {
    const name = contactName(contact) || contact.organization?.trim() || "";
    if (!name) {
      plan.skipped += 1;
      continue;
    }
    const emails = cleanList(contact.emails, (value) => (value.includes("@") ? value.toLowerCase() : ""));
    const phones = cleanList(contact.phones, normalizePhone);
    const birthday = birthdayIso(contact.birthday);
    const normalized = normalizeName(name);

    const existing =
      people.find((person) => emails.some((email) => person.emails.some((value) => value.toLowerCase() === email.toLowerCase()))) ??
      people.find((person) => phones.some((phone) => person.phones.some((value) => normalizePhone(value) === normalizePhone(phone)))) ??
      people.find((person) => nameKeys(person).includes(normalized)) ??
      null;

    if (!existing) {
      if (createdNames.has(normalized)) {
        plan.skipped += 1;
        continue;
      }
      createdNames.add(normalized);
      plan.create.push({
        displayName: name.slice(0, 200),
        firstName: contact.givenName?.trim() || null,
        lastName: contact.familyName?.trim() || null,
        aliases: contact.nickname?.trim() ? [contact.nickname.trim()] : [],
        organization: contact.organization?.trim() || null,
        emails,
        phones,
        birthday,
      });
      continue;
    }

    const patch: ContactImportPlan["update"][number] = { id: existing.id };
    const newEmails = emails.filter(
      (email) => !existing.emails.some((value) => value.toLowerCase() === email.toLowerCase()),
    );
    if (newEmails.length > 0) patch.emails = [...existing.emails, ...newEmails].slice(0, 8);
    const newPhones = phones.filter(
      (phone) => !existing.phones.some((value) => normalizePhone(value) === normalizePhone(phone)),
    );
    if (newPhones.length > 0) patch.phones = [...existing.phones, ...newPhones].slice(0, 8);
    if (!existing.birthday && birthday) patch.birthday = birthday;
    if (Object.keys(patch).length > 1) plan.update.push(patch);
    else plan.unchanged += 1;
  }
  return plan;
}

// ── Share button ───────────────────────────────────────────────────────────

/** First line (or first 120 characters) as a title, the rest as notes. */
export function splitShared(text: string): { title: string; rest: string | null } {
  const trimmed = text.trim();
  const [first = "", ...others] = trimmed.split("\n");
  const firstLine = first.trim();
  const title = firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine;
  const rest = [firstLine.length > 120 ? firstLine : "", ...others].join("\n").trim();
  return { title: title || "Shared from iPhone", rest: rest || null };
}
