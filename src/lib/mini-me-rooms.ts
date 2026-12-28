// Each room of his apartment grows from its own part of the day (Josh,
// 2026-12-25: "I should have more than one room available to me to update").
// Focus hours still open the big steps, wherever they stand. On top of that,
// four rooms have a short list of their own that only good days there open:
//
//   living room   days you moved      (a walk or workout, or 7,000 steps)
//   kitchen       days you logged a meal
//   bedroom       nights of 7 hours or more
//   bathroom      days you brushed your teeth (the habit)
//
// The loft is where he works: focus and finished tasks fill it, so it has no
// list here. Days are counted for good from the fresh start; a missed day
// takes nothing away. The day counts (3, 7, 14, 30) are chosen, not studied:
// see "room-days" in src/lib/research.ts. Pure; counting is in
// mini-me-earning.ts, what each thing looks like in mini-me-look.ts.

import type { SceneKey, HomeRoom } from "@/lib/mini-me-routine";

/** What a room counts. Each is one day at most, whatever you did. */
export type CareKey = "moved" | "ate" | "slept" | "brushed";

export type RoomItemKey =
  | "toys" | "coffee_table" | "sofa" | "console"
  | "kettle" | "dining_table" | "herbs" | "spices"
  | "bed_rug" | "dresser" | "tall_mirror" | "stars"
  | "bath_mat" | "towels" | "fern" | "mirror_lights";

export type RoomItem = { key: RoomItemKey; icon: string; name: string; days: number; blurb: string };

export type RoomLadder = {
  room: HomeRoom;
  care: CareKey;
  /** "3 more days with a walk or workout". */
  unit: { one: string; many: string };
  items: RoomItem[];
};

export const ROOM_NAME: Record<HomeRoom, string> = {
  living: "Living room",
  loft: "Loft",
  kitchen: "Kitchen",
  bedroom: "Bedroom",
  bath: "Bathroom",
};

/** Where he is, as the middle of a sentence. */
export const PLACE_WORDS: Record<SceneKey, string> = {
  living: "in the living room",
  loft: "up in the loft",
  kitchen: "in the kitchen",
  bedroom: "in the bedroom",
  bath: "in the bathroom",
  office: "at the office",
  car: "in his car",
  park: "at the park",
};

export const ROOM_LADDERS: RoomLadder[] = [
  {
    room: "living",
    care: "moved",
    unit: { one: "day you move", many: "days you move" },
    items: [
      { key: "toys", icon: "🧺", name: "Arlo's toy basket", days: 3, blurb: "Three days on your feet. Arlo noticed first." },
      { key: "coffee_table", icon: "🟤", name: "A coffee table", days: 7, blurb: "Somewhere to put his feet up after a walk." },
      { key: "sofa", icon: "🛋️", name: "A real sofa", days: 14, blurb: "The camp chair goes back in the car." },
      { key: "console", icon: "🎶", name: "A record player", days: 30, blurb: "Thirty days of moving. He puts on something good." },
    ],
  },
  {
    room: "kitchen",
    care: "ate",
    unit: { one: "day with a meal logged", many: "days with a meal logged" },
    items: [
      { key: "kettle", icon: "🫖", name: "A kettle", days: 3, blurb: "Tea before the emails." },
      { key: "dining_table", icon: "🍽️", name: "A dining table for two", days: 7, blurb: "The folding table goes. There's a chair for Ana now, and stools at the bar." },
      { key: "herbs", icon: "🌿", name: "Herbs and a runner", days: 14, blurb: "Basil on the bar. He'll use it, probably." },
      { key: "spices", icon: "🧂", name: "A spice shelf and a mixer", days: 30, blurb: "A kitchen somebody actually cooks in." },
    ],
  },
  {
    room: "bedroom",
    care: "slept",
    unit: { one: "night of 7 hours", many: "nights of 7 hours" },
    items: [
      { key: "bed_rug", icon: "🟣", name: "A soft rug", days: 3, blurb: "Warm feet at 4:30 in the morning." },
      { key: "dresser", icon: "🗄️", name: "A dresser", days: 7, blurb: "The laundry has somewhere to go." },
      { key: "tall_mirror", icon: "🪞", name: "A tall mirror", days: 14, blurb: "He checks the fit before he leaves." },
      { key: "stars", icon: "✨", name: "Stars over the bed", days: 30, blurb: "Thirty good nights, one for each star." },
    ],
  },
  {
    room: "bath",
    care: "brushed",
    unit: { one: "day you brush", many: "days you brush" },
    items: [
      { key: "bath_mat", icon: "🟦", name: "A bath mat", days: 3, blurb: "No more cold tile." },
      { key: "towels", icon: "🧖", name: "Good towels", days: 7, blurb: "The thick kind." },
      { key: "fern", icon: "🪴", name: "A fern", days: 14, blurb: "It likes the steam." },
      { key: "mirror_lights", icon: "💡", name: "Mirror lights", days: 30, blurb: "Thirty days of brushing, lit up." },
    ],
  },
];

export const ROOM_ITEMS: Array<RoomItem & { room: HomeRoom }> = ROOM_LADDERS.flatMap((l) => l.items.map((item) => ({ ...item, room: l.room })));

/** The room each thing he can earn or build stands in (what isn't named stands in the loft, where he works). */
const STANDS_IN: Record<string, HomeRoom> = {
  rug: "living", plant: "living", pictures: "living", arlo_cushion: "living", shoes: "living", bean_bag: "living",
  curtains: "bedroom", bed: "bedroom", nightstand: "bedroom",
  ...Object.fromEntries(ROOM_ITEMS.map((item) => [item.key, item.room])),
};
export const roomOf = (thing: string): HomeRoom => STANDS_IN[thing] ?? "loft";

export type RoomView = {
  room: HomeRoom;
  name: string;
  /** Good days so far. */
  days: number;
  items: Array<RoomItem & { state: "open" | "ready" | "next" | "later"; left: number }>;
  /** What's next and how far, or null when the room has everything. */
  next: (RoomItem & { left: number; pct: number; line: string }) | null;
};

/** Every room's list against its good days and what's been opened. */
export function roomViews(days: Record<CareKey, number>, opened: ReadonlySet<string>): RoomView[] {
  return ROOM_LADDERS.map((ladder) => {
    const count = days[ladder.care];
    const upNext = ladder.items.find((item) => !opened.has(item.key) && count < item.days) ?? null;
    const before = Math.max(0, ...ladder.items.map((i) => i.days).filter((d) => d <= count));
    return {
      room: ladder.room,
      name: ROOM_NAME[ladder.room],
      days: count,
      items: ladder.items.map((item) => ({
        ...item,
        left: Math.max(0, item.days - count),
        state: opened.has(item.key) ? ("open" as const) : count >= item.days ? ("ready" as const) : item === upNext ? ("next" as const) : ("later" as const),
      })),
      next: upNext
        ? {
            ...upNext,
            left: upNext.days - count,
            pct: Math.round(((count - before) / Math.max(1, upNext.days - before)) * 100),
            line: `${upNext.days - count} more ${upNext.days - count === 1 ? ladder.unit.one : ladder.unit.many}`,
          }
        : null,
    };
  });
}
