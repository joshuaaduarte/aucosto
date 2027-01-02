import { readFileSync } from "node:fs";
import { HOME_ROOMS } from "@/lib/mini-me-routine";
import { ROOM_ITEMS, roomOf } from "@/lib/mini-me-rooms";
import { describe, expect, it } from "vitest";
import {
  BUILDS,
  COMEBACK_AFTER_DAYS,
  PARTS,
  comebacks,
  FRESH_START_DAY,
  STEPS,
  addDays,
  bankedWeeks,
  buildPickFromEvents,
  deriveEarning,
  goodWeekOf,
  hoursLabel,
  liveFrom,
  mondayOf,
  openedFromEvents,
  partsForDay,
  revealOf,
  startModeFromEvents,
  tallyDays,
  weeksToBank,
  type DayTally,
  type OpenedReward,
} from "@/lib/mini-me-earning";
import { SHOP_ITEMS, type Purchase } from "@/lib/mini-me-focus";
import { NO_SLIPS, SWITCHABLE_PIECES, piecesOf, roomPieces } from "@/lib/mini-me-look";
import { FOOTPRINTS } from "@/lib/mini-me-scenes";

const day = (d: string, over: Partial<DayTally> = {}): DayTally => ({ day: d, blocks: 0, tasks: 0, picked: 0, habits: 0, ...over });
const opened = (key: string, over: Partial<OpenedReward> = {}): OpenedReward => ({ key, kind: "step", at: new Date(2026, 11, 26, 10), item: null, receipt: null, ...over });
const derive = (over: Partial<Parameters<typeof deriveEarning>[0]> = {}) =>
  deriveEarning({
    now: new Date(2026, 11, 31, 12),
    days: [],
    opened: [],
    purchases: [],
    pick: { key: "nightstand", base: 0 },
    mode: "fresh",
    restDays: new Set(),
    ...over,
  });
const old: Purchase[] = [
  { item: "printer", cost: 40, at: new Date(2026, 11, 20) },
  { item: "beanie", cost: 35, at: new Date(2026, 11, 21) },
];

/** Every named piece in a room's model (a GLB opens with its list of nodes as JSON). */
function artNames(room: string): string[] {
  const file = readFileSync(`public/mini-me/${room}.glb`);
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString("utf8")) as { nodes: Array<{ name?: string }> };
  return json.nodes.map((node) => node.name ?? "");
}

describe("fresh start", () => {
  it("starts bare: old purchases are packed away, nothing is owed for them", () => {
    const e = derive({ purchases: old, days: [day("2026-12-26", { blocks: 1 })] });
    expect(e.owned).toEqual([]);
    expect(e.has).toEqual([]);
    expect(e.packedAway).toBe(2);
    expect(e.parts).toBe(5);
    const pieces = roomPieces({ stage: 0, slips: NO_SLIPS, building: false, owned: e.owned, has: e.has });
    expect(pieces).toEqual(expect.arrayContaining(["desk_start", "chair_start", "start_boxes", "arlo_blanket", "unlock_arlo_happy"]));
    for (const gone of ["desk_proper", "bench", "rug", "curtains", "big_plant", "book_shelf", "nightstand", "wall_art", "unlock_lamp"]) expect(pieces).not.toContain(gone);
  });

  it("the undo brings the old room back and keeps what was earned since", () => {
    const e = derive({ purchases: [...old, { item: "headphones", cost: 5, at: new Date(2026, 11, 27) }], mode: "before", opened: [opened("lamp")], days: [day("2026-12-26", { blocks: 1 })] });
    expect(e.owned).toEqual(["beanie", "headphones"]);
    expect(e.has).toEqual(expect.arrayContaining(["desk", "rug", "printer", "made_rocket", "lamp"]));
    expect(e.has).not.toContain("woodshop");
    expect(e.parts).toBe(0);
    const pieces = roomPieces({ stage: 0, slips: NO_SLIPS, building: false, owned: e.owned, has: e.has });
    expect(pieces).toEqual(expect.arrayContaining(["desk_proper", "bench", "station_printer", "book_shelf"]));
    expect(pieces).not.toContain("start_boxes");
  });

  it("days before the start never count", () => {
    expect(derive({ days: [day("2026-12-24", { blocks: 9 })] }).blocks).toBe(0);
  });

  it("the newest start choice wins", () => {
    expect(startModeFromEvents([])).toBe("fresh");
    expect(startModeFromEvents([{ meta: { mode: "before" }, at: new Date(1) }, { meta: { mode: "fresh" }, at: new Date(2) }])).toBe("fresh");
  });
});

describe("steps", () => {
  it("get further apart, and every chapter is in order", () => {
    const hours = STEPS.map((s) => s.hours);
    expect([...hours].sort((a, b) => a - b)).toEqual(hours);
    expect(STEPS.filter((s) => s.chapter).map((s) => s.chapter)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("the first clean block is a present, and it stays one until it's opened", () => {
    const one = derive({ days: [day("2026-12-26", { blocks: 1, tasks: 2 })] });
    expect(one.ready).toEqual([expect.objectContaining({ key: "lamp", kind: "step", receipt: "25 m of focus over 1 day, 2 tasks done" })]);
    expect(one.has).toEqual([]);
    expect(one.next?.key).toBe("curtains");
    const after = derive({ days: [day("2026-12-26", { blocks: 1 })], opened: [opened("lamp")] });
    expect(after.ready).toEqual([]);
    expect(after.has).toEqual(["lamp"]);
  });

  it("5 focused hours open the desk", () => {
    const twelve = [day("2026-12-26", { blocks: 6 }), day("2026-12-27", { blocks: 6 })];
    expect(derive({ days: twelve }).ready.map((r) => r.key)).toEqual(["lamp", "curtains", "chart", "desk"]);
    expect(derive({ days: [day("2026-12-26", { blocks: 6 }), day("2026-12-27", { blocks: 5 })] }).next).toMatchObject({ key: "desk", blocksLeft: 1 });
  });

  it("at most ten blocks a day count", () => {
    const e = derive({ days: [day("2026-12-31", { blocks: 16 })] });
    expect(e.blocks).toBe(10);
    expect(e.dayFull).toBe(true);
  });

  it("a step whose art isn't made waits instead of opening", () => {
    const days = Array.from({ length: 20 }, (_, i) => day(addDays("2026-12-25", i), { blocks: 9 })); // 75 h
    const e = derive({ now: new Date(2027, 0, 14, 12), days });
    expect(e.steps.find((s) => s.key === "garden")?.state).toBe("making");
    expect(e.ready.map((r) => r.key)).not.toContain("garden");
    expect(e.next?.key).toBe("moving");
  });

  it("says how long it takes at his pace, once there's a pace", () => {
    expect(derive({ days: [day("2026-12-26", { blocks: 5 })], now: new Date(2026, 11, 26, 12) }).next?.soon).toBeNull();
    // 12 blocks over 6 days = 50 min a day; the rug is 8 blocks (3 h 20 m) off.
    const e = derive({ days: ["25", "27", "29"].map((d) => day(`2026-12-${d}`, { blocks: 4 })) });
    expect(e.next).toMatchObject({ key: "rug", blocksLeft: 8, soon: "about 4 days" });
  });
});

describe("builds", () => {
  const days = [day("2026-12-26", { tasks: 3, picked: 1 })];

  it("tasks build the nightstand first, picked ones twice", () => {
    expect(derive({ days }).build).toMatchObject({ key: "nightstand", done: 4, left: 1, finished: false });
  });

  it("a finished build is a present, then he picks the next, with a few spare steps carried", () => {
    const more = [...days, day("2026-12-27", { tasks: 6 })]; // 10 steps
    expect(derive({ days: more }).ready).toEqual([expect.objectContaining({ key: "nightstand", kind: "build" })]);
    const free = derive({ days: more, opened: [opened("nightstand", { kind: "build" })] });
    expect(free.build).toBeNull();
    expect(free.nextBuildBase).toBe(7);
    const next = derive({ days: more, opened: [opened("nightstand", { kind: "build" })], pick: { key: "book_shelf", base: 7 } });
    expect(next.build).toMatchObject({ key: "book_shelf", done: 3 });
  });

  it("at most eight steps a day", () => {
    expect(derive({ days: [day("2026-12-26", { tasks: 20, picked: 3 })] }).stepsTotal).toBe(8);
  });

  it("prints and woodwork wait for their station", () => {
    const e = derive({ opened: [opened("printer")] });
    expect(e.builds.find((b) => b.key === "made_rocket")?.state).toBe("open");
    expect(e.builds.find((b) => b.key === "made_stool")).toMatchObject({ state: "locked", lockedBy: "Opens with the woodshop" });
  });

  it("reads the newest pick, and starts on the nightstand", () => {
    expect(buildPickFromEvents([])).toEqual({ key: "nightstand", base: 0 });
    expect(buildPickFromEvents([{ meta: { build: "book_shelf", base: 7 }, at: new Date(2) }, { meta: { build: "made_vase", base: 1 }, at: new Date(1) }])).toEqual({ key: "book_shelf", base: 7 });
  });
});

describe("good weeks", () => {
  const good = ["26", "27", "28", "29", "30"].map((d) => day(`2026-12-${d}`, { blocks: 1 }));

  it("the first days join the first full week", () => {
    expect(mondayOf("2026-12-25")).toBe("2026-12-21");
    expect(goodWeekOf("2026-12-25")).toBe("2026-12-28");
    expect(goodWeekOf("2027-01-04")).toBe("2027-01-04");
    expect(derive().week).toMatchObject({ days: 0, need: 5, until: "2027-01-03" });
  });

  it("a block on five days leaves a surprise that keeps its secret", () => {
    const e = derive({ days: good });
    const gift = e.ready.find((r) => r.kind === "gift");
    expect(gift).toMatchObject({ key: "gift-2026-12-28", item: "arlo_cushion", title: "A good week" });
    expect(derive({ days: good.slice(1) }).ready.some((r) => r.kind === "gift")).toBe(false);
  });

  it("a rest day takes one off", () => {
    expect(derive({ days: good.slice(1), restDays: new Set(["2026-12-31"]) }).ready.some((r) => r.kind === "gift")).toBe(true);
  });

  it("gifts come in order, then turn into parts", () => {
    const gifts = (["arlo_cushion", "shoes", "poster"] as const).map((item, i) => opened(`gift-${i}`, { kind: "gift", item }));
    const e = derive({ days: good, opened: gifts });
    expect(e.has).toEqual(["arlo_cushion", "shoes", "poster"]);
    expect(e.ready.find((r) => r.kind === "gift")?.item).toBe("parts");
    const paid = derive({ opened: [...gifts, opened("gift-2026-12-28", { kind: "gift", item: "parts" })] });
    expect(paid.parts).toBe(40);
    expect(paid.has).not.toContain("parts");
  });
});

describe("parts", () => {
  it("add up by day and are spent only on what was bought since the start", () => {
    expect(partsForDay(day("2026-12-26", { blocks: 3, tasks: 4, picked: 1, habits: 2 }))).toBe(3 * 2 + 3 + 3 * 2 + 4 + 2);
    const e = derive({ days: [day("2026-12-26", { blocks: 10, tasks: 8 })], purchases: [...old, { item: "beanie", cost: 30, at: new Date(2026, 11, 28) }] });
    expect(e.parts).toBe(23 + 16 - 30);
    expect(e.owned).toEqual(["beanie"]);
  });

  it("nothing in the shop is a day's work", () => {
    const strong = partsForDay(day("2026-12-26", { blocks: 8, tasks: 4, picked: 3, habits: 3 }));
    for (const item of SHOP_ITEMS) expect(item.cost).toBeGreaterThan(strong * 2);
  });
});

describe("day totals and saved weeks", () => {
  it("counts blocks, tasks, the day's three and habits by local day", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h);
    const days = tallyDays({
      blocks: [at(24, 10), at(26, 9), at(26, 10)],
      tasks: [{ id: "a", at: at(26, 12) }, { id: "b", at: at(27, 12) }],
      habits: [at(27, 7)],
      picks: new Map([["2026-12-26", ["a", "b"]]]),
      from: FRESH_START_DAY,
    });
    expect(days).toEqual([day("2026-12-26", { blocks: 2, tasks: 1, picked: 1 }), day("2026-12-27", { tasks: 1, habits: 1 })]);
  });

  it("saves a week two days after it ends, once, and reads on from there", () => {
    const live = [day("2026-12-26", { blocks: 2 }), day("2026-12-29", { blocks: 3 }), day("2027-01-05", { blocks: 1 })];
    expect(weeksToBank([], live, "2026-12-29")).toEqual([]);
    expect(weeksToBank([], live, "2026-12-30")).toEqual([{ monday: "2026-12-21", days: [live[0]] }]);
    const both = weeksToBank([], live, "2027-01-06");
    expect(both.map((w) => w.monday)).toEqual(["2026-12-21", "2026-12-28"]);
    const saved = bankedWeeks(both.map((w) => ({ refId: w.monday, meta: { days: w.days } })));
    expect(saved).toEqual(both);
    expect(liveFrom(saved)).toBe("2027-01-04");
    expect(liveFrom([])).toBe(FRESH_START_DAY);
    expect(weeksToBank(saved, live, "2027-01-06")).toEqual([]);
  });

  it("a missing week ends the run, so its days are counted live", () => {
    const rows = ["2026-12-21", "2027-01-04"].map((refId) => ({ refId, meta: { days: [] } }));
    expect(liveFrom(bankedWeeks(rows))).toBe("2026-12-28");
  });
});

describe("opening", () => {
  it("keeps the first opening of each thing", () => {
    const rows = [
      { refId: "lamp", meta: { kind: "step", receipt: "second" }, at: new Date(2) },
      { refId: "lamp", meta: { kind: "step", receipt: "first" }, at: new Date(1) },
      { refId: "x", meta: { kind: "nope" }, at: new Date(3) },
    ];
    expect(openedFromEvents(rows)).toEqual([expect.objectContaining({ key: "lamp", receipt: "first" })]);
  });

  it("everything he can open puts something in the room that the art has", () => {
    const things = [
      ...ROOM_ITEMS.map((i) => ({ key: i.key, kind: "room" as const, item: null })),
      ...STEPS.filter((s) => s.ready).map((s) => ({ key: s.key, kind: "step" as const, item: null })),
      ...BUILDS.map((b) => ({ key: b.key, kind: "build" as const, item: null })),
      ...(["arlo_cushion", "shoes", "poster"] as const).map((item) => ({ key: "gift-x", kind: "gift" as const, item })),
    ];
    for (const thing of things) {
      const pieces = piecesOf(revealOf(thing).thing);
      expect(pieces.length, thing.key).toBeGreaterThan(0);
      for (const piece of pieces) {
        expect(SWITCHABLE_PIECES as readonly string[]).toContain(piece);
        // It stands in the room the present waits in.
        expect(artNames(roomOf(revealOf(thing).thing)), piece).toContain(piece);
      }
    }
    for (const name of ["start_boxes", "gift_box", "rug", "big_plant", "nightstand", "book_shelf", "arlo_blanket", "arlo_cushion", "wall_art", "bench"]) {
      expect(HOME_ROOMS.some((room) => FOOTPRINTS[room][name]), name).toBe(true);
    }
  });

  it("writes hours the short way", () => {
    expect(hoursLabel(0.4167)).toBe("25 m");
    expect(hoursLabel(3.333)).toBe("3 h 20 m");
    expect(hoursLabel(5)).toBe("5 h");
    expect(hoursLabel(41.7)).toBe("41 h");
  });
});

describe("coming back", () => {
  const blocks = (...days: string[]) => days.map((d) => day(d, { blocks: 1 }));

  it("pays the first clean block after two or more days off, once", () => {
    expect(comebacks(blocks("2026-12-25", "2026-12-26", "2026-12-28"), "2026-12-28").days).toEqual([]);
    expect(comebacks(blocks("2026-12-25", "2026-12-28", "2026-12-29"), "2026-12-29").days).toEqual(["2026-12-28"]);
    // A start with nothing in it is a gap too.
    expect(comebacks(blocks("2026-12-27"), "2026-12-27").days).toEqual(["2026-12-27"]);
  });

  it("says when the next block would count, and today only once it does", () => {
    const e = derive({ now: new Date(2026, 11, 28, 9), days: blocks("2026-12-25") });
    expect(e.comeback).toEqual({ ready: true, today: false });
    expect(e.parts).toBe(5);
    const back = derive({ now: new Date(2026, 11, 28, 12), days: blocks("2026-12-25", "2026-12-28") });
    expect(back.comeback).toEqual({ ready: false, today: true });
    expect(back.parts).toBe(10 + PARTS.comeback);
    expect(derive({ now: new Date(2026, 11, 27, 9), days: blocks("2026-12-25") }).comeback.ready).toBe(false);
  });

  it("never beats showing up", () => {
    expect(PARTS.comeback).toBeLessThan(COMEBACK_AFTER_DAYS * partsForDay(day("2026-12-26", { blocks: 1 })));
  });

  it("pays a little for a green day, and keeps it through a saved week", () => {
    const [day] = tallyDays({ blocks: [], tasks: [], habits: [], picks: new Map(), green: ["2026-12-29"], from: "2026-12-25" });
    expect(partsForDay(day!)).toBe(PARTS.green);
    const [week] = bankedWeeks([{ refId: "2026-12-21", meta: { days: [day] } }]);
    expect(week!.days[0]!.green).toBe(true);
  });
});
