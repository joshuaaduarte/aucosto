import { describe, expect, it } from "vitest";
import {
  cleanupStateFromEvents,
  fieldsToRestore,
  hideKey,
  isOwnCard,
  mergeKey,
  mergedFields,
  notAPersonReason,
  suggestCleanup,
  suggestHides,
  suggestMerges,
  type CleanupPerson,
  type MergeFields,
} from "@/lib/rolodex-cleanup";

function person(id: string, displayName: string, over: Partial<CleanupPerson> = {}): CleanupPerson {
  return {
    id,
    displayName,
    firstName: null,
    lastName: null,
    relationshipType: null,
    organization: null,
    contactKind: "person",
    emails: [],
    phones: [],
    birthday: null,
    lastContactAt: null,
    inCircle: false,
    ...over,
  };
}
const fields = (over: Partial<MergeFields> = {}): MergeFields => ({
  firstName: null, lastName: null, aliases: [], relationshipType: null, organization: null, role: null,
  emails: [], phones: [], addresses: [], socials: [], birthday: null, importantDates: [], notes: null,
  preferences: null, giftIdeas: [], communicationNotes: null, collaborationNotes: null, sensitivities: null,
  ...over,
});
const owner = { name: "Sam", email: "samuel.rivers12@example.com" };

describe("suggestMerges", () => {
  it("ticks a same-name pair when one card is bare, keeping the one with history", () => {
    const [m] = suggestMerges([
      person("bare", "Lee", { relationshipType: "manager", organization: "Acme" }),
      person("full", "Lee", { lastName: "Park", phones: ["(555) 010-2000"], lastContactAt: "2026-12-01T00:00:00Z" }),
    ]);
    expect(m).toMatchObject({ sure: true, keep: { id: "full" }, from: { id: "bare" } });
  });
  it("offers a same name with different details unticked", () => {
    const [m] = suggestMerges([person("a", "Lee", { phones: ["5550102000"] }), person("b", "Lee", { phones: ["5550103000"] })]);
    expect(m!.sure).toBe(false);
  });
  it("never ticks two different surnames", () => {
    const [m] = suggestMerges([person("a", "Lee", { lastName: "Park" }), person("b", "Lee", { lastName: "Chan", phones: ["5550103000"] })]);
    expect(m!.sure).toBe(false);
  });
  it("matches a shared number whatever its format, ticked only when the names fit", () => {
    expect(suggestMerges([person("a", "Rob G.", { phones: ["+1 (555) 010-6040"] }), person("b", "Rob G. G.", { phones: ["5550106040"] })])[0]).toMatchObject({
      sure: true,
      reason: "Same phone number",
    });
    expect(suggestMerges([person("a", "Mom", { phones: ["5550106040"] }), person("b", "Uncle", { phones: ["5550106040"] })])[0]!.sure).toBe(false);
  });
  it("leaves similar names, first name vs full name, pets and skipped pairs alone", () => {
    expect(suggestMerges([person("a", "Dad"), person("b", "Dada"), person("c", "Lee"), person("d", "Lee Park")])).toEqual([]);
    expect(suggestMerges([person("a", "Rex"), person("b", "Rex", { contactKind: "pet" })])).toEqual([]);
    expect(suggestMerges([person("a", "Lee"), person("b", "Lee")], new Set([mergeKey("b", "a")]))).toEqual([]);
  });
});

describe("suggestHides", () => {
  it.each(["AP World History", "Pre-Ap English", "Spanish 3", "Best Buy", "BMW Seattle", "Wells Fargo", "ed@shop.com", "+1 555 010 2000", "WHS Soccer ⚽️", "Home 🏡"])(
    "%s isn't a person",
    (name) => expect(notAPersonReason(name)).toBeTruthy(),
  );
  it.each(["Paris English", "Chase Miller", "Target Jones", "X", "Fed", "李雷", "🌸", "Grace Homer", "I Park", "Apple Martin"])("%s could be", (name) =>
    expect(notAPersonReason(name)).toBeNull(),
  );
  it("knows the owner's own cards by name start and surname", () => {
    expect(isOwnCard("Sam Rivers", owner)).toBe(true);
    expect(isOwnCard("Samuel Rivers", owner)).toBe(true);
    expect(isOwnCard("Ana Rivers", owner)).toBe(false);
    expect(isOwnCard("Sam", owner)).toBe(false);
  });
  it("leaves anyone with history, a relationship or a place in your people", () => {
    const list = [
      person("a", "Best Buy", { lastContactAt: "2026-12-01T00:00:00Z" }),
      person("b", "TSA", { relationshipType: "friend" }),
      person("c", "BMW", { inCircle: true }),
      person("d", "Twitter"),
      person("e", "Wells Fargo"),
    ];
    expect(suggestHides(list, owner, new Set([hideKey("e")])).map((h) => h.person.id)).toEqual(["d"]);
  });
  it("puts a card in one list only", () => {
    const listed = [person("a", "Best Buy"), person("b", "Best Buy")];
    const out = suggestCleanup(listed, { details: [], lastContacts: new Map(), circle: new Set(), skipped: new Set(), owner });
    expect(out.hides).toHaveLength(2);
    expect(out.merges).toHaveLength(0);
  });
});

describe("cleanupStateFromEvents", () => {
  const merged = { type: "rolodex.people_merged", refId: "m1", meta: { keepId: "a", keepName: "A", fromId: "b", fromName: "B" } };
  it("hides, shows again, merges and undoes", () => {
    const hide = (hidden: boolean) => ({ type: "rolodex.hidden_set", refId: "c", meta: { hidden } });
    expect([...cleanupStateFromEvents([hide(true), merged]).hidden].sort()).toEqual(["b", "c"]);
    const after = cleanupStateFromEvents([hide(true), merged, hide(false), { type: "rolodex.merge_undone", refId: "m1", meta: null }]);
    expect(after.hidden.size).toBe(0);
    expect(after.merges).toEqual([]);
  });
});

describe("merging fields", () => {
  it("fills blanks, joins lists and keeps what the card already says", () => {
    const patch = mergedFields(
      fields({ organization: "Acme Motors", relationshipType: "coworker", phones: [{ label: "m", value: "555-010-2000" }], notes: "Likes tea" }),
      fields({ organization: "Acme", relationshipType: "manager", birthday: "1990-01-01", phones: [{ label: "p", value: "(555) 010-2000" }, { label: "w", value: "5550109999" }], notes: "Met in May" }),
    );
    expect(patch).toEqual({
      relationshipType: "manager",
      birthday: "1990-01-01",
      phones: [{ label: "m", value: "555-010-2000" }, { label: "w", value: "5550109999" }],
      notes: "Likes tea\n\nMet in May",
    });
  });
  it("changes nothing when the other card adds nothing", () => {
    expect(mergedFields(fields({ relationshipType: "friend" }), fields({ relationshipType: "coworker" }))).toEqual({});
  });
  it("on undo, leaves a field edited since the merge", () => {
    const record = { before: { birthday: null, notes: null }, after: { birthday: "1990-01-01", notes: "x" } };
    expect(fieldsToRestore(record, fields({ birthday: "1990-01-01", notes: "x, edited" }))).toEqual({ birthday: null });
  });
});
