import { describe, expect, it } from "vitest";
import {
  attendeeNotes,
  matchAttendee,
  parseAttendees,
  phoneEventRows,
  planContactImport,
  splitShared,
  type PersonKeys,
} from "@/lib/phone-sync";

const person = (over: Partial<PersonKeys>): PersonKeys => ({
  id: "p1",
  displayName: "Troy Smith",
  firstName: "Troy",
  lastName: "Smith",
  aliases: [],
  emails: [],
  phones: [],
  birthday: null,
  ...over,
});

describe("phone calendar rows", () => {
  const base = {
    key: "abc@2026-12-08T17:00:00Z",
    title: "Dash sync",
    start: "2026-12-08T17:00:00.000Z",
    end: "2026-12-08T18:00:00.000Z",
  };

  it("keeps attendees on a With: line and reads them back", () => {
    const [row] = phoneEventRows([
      { ...base, calendarTitle: "Work", attendees: [{ name: "Troy Smith", email: "Troy@x.com" }, { name: "ana@y.com", email: "ana@y.com" }] },
    ]);
    expect(row?.externalId).toBe("phone:abc@2026-12-08T17:00:00Z");
    expect(row?.notes).toBe("With: Troy Smith <Troy@x.com>, ana@y.com\nCalendar: Work");
    expect(parseAttendees(row?.notes)).toEqual([
      { name: "Troy Smith", email: "troy@x.com" },
      { name: "ana@y.com", email: "ana@y.com" },
    ]);
  });

  it("skips cancelled, bad dates, repeats and events a linked feed already has", () => {
    const rows = phoneEventRows(
      [
        base,
        { ...base },
        { ...base, key: "c", status: "cancelled" },
        { ...base, key: "d", start: "nope" },
        { ...base, key: "e", title: "From Google" },
      ],
      [{ title: "from google", startsAt: new Date(base.start) }],
    );
    expect(rows.map((row) => row.externalId)).toEqual(["phone:abc@2026-12-08T17:00:00Z"]);
  });

  it("has no notes when nobody else is invited", () => {
    expect(attendeeNotes([], null)).toBeNull();
  });
});

describe("matching attendees to people", () => {
  const people = [person({ emails: ["troy@x.com"] }), person({ id: "p2", displayName: "Troy Baker", lastName: "Baker" })];

  it("matches by email first", () => {
    expect(matchAttendee({ name: "T", email: "TROY@x.com" }, people)?.id).toBe("p1");
  });

  it("matches a unique full name but never a first name alone", () => {
    expect(matchAttendee({ name: "Troy Baker" }, people)?.id).toBe("p2");
    expect(matchAttendee({ name: "Troy" }, people)).toBeNull();
  });
});

describe("contact import plan", () => {
  it("creates new people and only fills gaps on existing ones", () => {
    const existing = [person({ phones: ["(555) 123-4567"], emails: ["troy@x.com"] })];
    const plan = planContactImport(
      [
        { id: "1", givenName: "Troy", familyName: "Smith", phones: ["+1 555 123 4567"], emails: ["troy@x.com", "troy@home.com"], birthday: "1604-03-02" },
        { id: "2", givenName: "Ana", familyName: "Duarte", nickname: "Annie" },
        { id: "3", givenName: "Ana", familyName: "Duarte" },
        { id: "4" },
      ],
      existing,
    );
    expect(plan.update).toEqual([
      { id: "p1", emails: ["troy@x.com", "troy@home.com"], birthday: "1604-03-02T12:00:00.000Z" },
    ]);
    expect(plan.create).toHaveLength(1);
    expect(plan.create[0]).toMatchObject({ displayName: "Ana Duarte", aliases: ["Annie"] });
    expect(plan.skipped).toBe(2);
  });

  it("counts people with nothing new as unchanged", () => {
    const plan = planContactImport([{ id: "1", givenName: "Troy", familyName: "Smith" }], [person({})]);
    expect(plan.unchanged).toBe(1);
    expect(plan.update).toEqual([]);
  });
});

describe("shared text", () => {
  it("uses the first line as the title", () => {
    expect(splitShared("Read this\nhttps://x.com/a")).toEqual({ title: "Read this", rest: "https://x.com/a" });
  });

  it("shortens a long first line and keeps it whole in the notes", () => {
    const long = "a".repeat(150);
    const result = splitShared(long);
    expect(result.title.length).toBe(118);
    expect(result.rest).toBe(long);
  });
});
