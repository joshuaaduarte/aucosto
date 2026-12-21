import { describe, expect, it } from "vitest";
import {
  appendAutoBody,
  autoLinkedInteractionIds,
  exactMentionMatches,
  findNamedPeople,
  groupMentionsByName,
  joinNames,
  linkedPairsFromEvents,
  mentionGroupLine,
  nameFromMention,
  splitByHistory,
  type NameCandidate,
} from "@/lib/person-names";

const people: NameCandidate[] = [
  { id: "ana", displayName: "Ana Duarte", firstName: "Ana", lastName: "Duarte", hasHistory: true },
  { id: "dustin", displayName: "Dustin Park", firstName: "Dustin", lastName: "Park", hasHistory: false },
  { id: "troy", displayName: "Troy", hasHistory: false },
  { id: "chris1", displayName: "Chris Allen", firstName: "Chris", hasHistory: false },
  { id: "chris2", displayName: "Chris Moreno", firstName: "Chris", hasHistory: false },
  { id: "mark", displayName: "Mark Lee", firstName: "Mark", lastName: "Lee", hasHistory: false },
  { id: "will", displayName: "Will Ortiz", firstName: "Will", hasHistory: false },
  { id: "sam1", displayName: "Sam Hill", firstName: "Sam", hasHistory: true },
  { id: "sam2", displayName: "Sam Wu", firstName: "Sam", hasHistory: false },
  { id: "kat", displayName: "Katherine Bell", firstName: "Katherine", aliases: ["Kat"], hasHistory: false },
];

const ids = (text: string) => findNamedPeople(text, people).map((m) => m.personId);

describe("findNamedPeople", () => {
  it("matches the spec examples", () => {
    expect(ids("Breakfast with Ana (Noah's Bagels)")).toEqual(["ana"]);
    expect(ids("Call Dustin to check in")).toEqual(["dustin"]);
    expect(ids("Dinner with Ana and Troy")).toEqual(["ana", "troy"]);
    expect(ids("With Ana.")).toEqual(["ana"]);
    expect(ids("Dash meeting with Troy")).toEqual(["troy"]);
  });

  it("does not match the spec counter-examples", () => {
    expect(ids("Review each process spec sheet")).toEqual([]);
    expect(ids("Mark tickets as done")).toEqual([]);
    expect(ids("Will call the bank")).toEqual([]);
    expect(ids("Drive to Holy Spirit")).toEqual([]);
    expect(ids("Mass at Holy Spirit")).toEqual([]);
  });

  it("matches full names anywhere, any case", () => {
    expect(ids("Notes from mark lee review")).toEqual(["mark"]);
    expect(ids("Ana Duarte stopped by")).toEqual(["ana"]);
  });

  it("follows lists after a cue", () => {
    expect(ids("Lunch with Ana, Troy and Dustin")).toEqual(["ana", "troy", "dustin"]);
    expect(ids("Drinks w/ Troy & Ana")).toEqual(["troy", "ana"]);
  });

  it("needs a capital letter after the cue", () => {
    expect(ids("lunch with ana")).toEqual([]);
  });

  it("skips possessives", () => {
    expect(ids("Ana's birthday")).toEqual([]);
    expect(ids("Dinner for Ana Duarte's birthday")).toEqual([]);
    expect(ids("Call Dustin's office")).toEqual([]);
  });

  it("links nobody when a first name is shared and nobody has history", () => {
    expect(ids("Coffee with Chris")).toEqual([]);
  });

  it("picks the only one with history when a first name is shared", () => {
    expect(ids("Coffee with Sam")).toEqual(["sam1"]);
  });

  it("does not guess a first name when another surname follows", () => {
    expect(ids("Coffee with Ana Smith")).toEqual([]);
    expect(ids("Call with Troy Monday")).toEqual(["troy"]);
  });

  it("uses nicknames after a cue", () => {
    expect(ids("Caught up with Kat")).toEqual(["kat"]);
  });

  it("leaves @mentions to the mention parser", () => {
    expect(ids("Lunch with @Ana")).toEqual([]);
    expect(ids("@insight met with Troy today. Saw Dustin")).toEqual(["dustin"]);
  });

  it("counts your people without a cue", () => {
    expect(ids("Walk Ana around the block")).toEqual(["ana"]);
    expect(ids("Send handoff to Sam")).toEqual(["sam1"]);
    expect(ids("Buy flowers for Ana")).toEqual(["ana"]);
  });

  it("keeps strangers behind a cue", () => {
    expect(ids("Send handoff to Dustin")).toEqual([]);
    expect(ids("Drive to Troy")).toEqual([]);
  });

  it("does not read your people's names into possessives, common words or other surnames", () => {
    expect(ids("Plan Ana's birthday")).toEqual([]);
    expect(ids("Sam Smith dropped by")).toEqual([]);
  });

  it("prefers your inner circle when a first name is shared", () => {
    const circle: NameCandidate[] = [
      { id: "troy", displayName: "Troy", lastName: "Schmidt", hasHistory: false, close: true },
      { id: "troyg", displayName: "Troy Gustin", hasHistory: false },
      { id: "arlo", displayName: "Arlo", hasHistory: true },
      { id: "willc", displayName: "Will", hasHistory: true },
    ];
    const find = (text: string) => findNamedPeople(text, circle).map((m) => m.personId);
    expect(find("Dash huddle with Troy")).toEqual(["troy"]);
    expect(find("Walk Arlo")).toEqual(["arlo"]);
    expect(find("Troy Gustin intro")).toEqual(["troyg"]);
    expect(find("Will call the bank")).toEqual([]);
  });

  it("knows other cues", () => {
    expect(ids("1:1 Troy")).toEqual(["troy"]);
    expect(ids("Texted Dustin")).toEqual(["dustin"]);
    expect(ids("FaceTime with Ana")).toEqual(["ana"]);
  });
});

describe("automatic contact rows", () => {
  it("appends a title once", () => {
    const one = appendAutoBody(null, "Breakfast with Ana");
    expect(one).toBe('From "Breakfast with Ana"');
    const two = appendAutoBody(one, "Dinner with Ana and Troy");
    expect(two.split("\n")).toHaveLength(2);
    expect(appendAutoBody(two, "Breakfast with Ana")).toBe(two);
  });

  it("reads linked pairs from events", () => {
    const pairs = linkedPairsFromEvents([
      { refId: "time:1", meta: { people: [{ personId: "ana" }, { personId: "troy" }] } },
      { refId: null, meta: { people: [{ personId: "x" }] } },
    ]);
    expect([...pairs].sort()).toEqual(["ana|time:1", "troy|time:1"]);
  });

  it("forgets a link whose contact row was lost, not one you removed", () => {
    const events = [
      { refId: "time:1", meta: { people: [{ personId: "ana", interactionId: "i1" }, { personId: "troy", interactionId: "i2" }] } },
    ];
    expect(autoLinkedInteractionIds(events)).toEqual(["i1", "i2"]);
    expect([...linkedPairsFromEvents(events, new Set(["i2"]))]).toEqual(["ana|time:1"]);
  });

  it("joins names", () => {
    expect(joinNames(["Ana"])).toBe("Ana");
    expect(joinNames(["Ana", "Dustin"])).toBe("Ana and Dustin");
    expect(joinNames(["Ana", "Dustin", "Troy"])).toBe("Ana, Dustin and Troy");
  });
});

describe("old mentions", () => {
  it("capitalises a mention name", () => {
    expect(nameFromMention("kareem")).toBe("Kareem");
    expect(nameFromMention("mary jane")).toBe("Mary Jane");
  });

  it("matches exactly, never partly", () => {
    const list = [
      { id: "1", displayName: "Diana Ross", firstName: "Diana", hasHistory: false },
      { id: "2", displayName: "Kareem", hasHistory: false },
    ];
    expect(exactMentionMatches("ana", list)).toEqual([]);
    expect(exactMentionMatches("kareem", list).map((p) => p.id)).toEqual(["2"]);
    expect(exactMentionMatches("diana", list).map((p) => p.id)).toEqual(["1"]);
  });

  it("groups by name, most mentioned first", () => {
    const groups = groupMentionsByName([
      { id: "a", mentionedName: "jason" },
      { id: "b", mentionedName: "kareem" },
      { id: "c", mentionedName: "Kareem" },
      { id: "d", mentionedName: "kareem" },
      { id: "e", mentionedName: "insight" },
    ]);
    expect(groups[0]).toMatchObject({ name: "Kareem", count: 3, mentionIds: ["b", "c", "d"] });
    expect(groups).toHaveLength(2);
    expect(mentionGroupLine(groups[0]!)).toBe("Kareem came up 3 times.");
    expect(mentionGroupLine(groups[1]!)).toBe("Jason came up once.");
  });
});

describe("splitByHistory", () => {
  it("puts recent contact first, then everyone else by name", () => {
    const { seen, rest } = splitByHistory([
      { displayName: "Zed", lastInteractionAt: null },
      { displayName: "Ana", lastInteractionAt: "2026-12-01T00:00:00.000Z" },
      { displayName: "Bob", lastInteractionAt: null },
      { displayName: "Troy", lastInteractionAt: "2026-12-08T00:00:00.000Z" },
    ]);
    expect(seen.map((p) => p.displayName)).toEqual(["Troy", "Ana"]);
    expect(rest.map((p) => p.displayName)).toEqual(["Bob", "Zed"]);
  });
});
