// The one list of Mini Josh's places. Each scene (one GLB in public/mini-me/)
// names its stations (where he stands or sits, and the floor point he walks
// to first), the open floor every walk passes through, its set camera
// views, what a tap on a piece does, and which pieces can be rearranged.
// The 3D room (me/_components/room-live-scene.ts) reads all of it from here,
// and tests/mini-me-scenes.test.ts checks it against the measured size of
// every piece (mini-me-footprints.json, written by
// scripts/mini-me-footprints.mjs after an art rebuild): walking lanes keep
// clear of furniture and no arrangement puts one thing inside another.
// Adding a scene, a station or a movable part = one entry here + the art.
//
// Coordinates are the app's: x right, y up, z toward the viewer (Blender's
// (x, y, z) is (x, z, -y) here). Floor points are [x, z]. Pure: no three.js.

import type { ActivityKey, SceneKey, StationKey } from "@/lib/mini-me-routine";
import footprints from "./mini-me-footprints.json";

export type Spot = readonly [number, number];
/** min x, y, z then max x, y, z. */
export type Box = readonly [number, number, number, number, number, number];

export type StationDef = {
  /** Where he stands or sits and which way he faces. */
  at: Spot;
  yaw: number;
  /** A floor point he walks to first (in front of furniture). */
  exit: Spot;
  /** Lift when sitting (bean bag, bed edge) or lying. */
  lift: number;
  /** He hops on and off seats instead of sliding through them: how high the hop goes. */
  hop?: number;
  /** A chair at a desk or table: it slides back with him so his legs come out from under before he gets up. */
  pull?: { node: string; by: Spot };
  /** The pieces he's meant to touch here (his seat, the desk he reaches over). */
  uses?: string[];
};

export type ViewKey = "desk" | "bed" | "workshop" | "top";
export type ViewDef = { look: readonly [number, number, number]; zoom: number; tilt: number };
export type TapStation = { station: StationKey; key: ActivityKey; label: string };

export type SceneDef = {
  /** The open floor each walk passes through (null where he doesn't walk between stations). */
  hub: Spot | null;
  stations: Partial<Record<StationKey, StationDef>>;
  views: Partial<Record<ViewKey, ViewDef>>;
  /** Pieces you can tap to send him over. */
  taps: Record<string, TapStation>;
};

const TOP: ViewDef = { look: [0, 0, 0], zoom: 0.1, tilt: 1 };
const PI = Math.PI;

export const SCENES: Record<SceneKey, SceneDef> = {
  room: {
    hub: [1.1, -0.9],
    stations: {
      // Square to the desk: he sits at the front of the chair with his legs under the desk.
      desk: { at: [-1.4, -2.84], yaw: PI, exit: [0.0, -1.75], lift: 0.06, hop: 0.75, pull: { node: "chair", by: [0, 1.0] }, uses: ["chair", "desk"] },
      printer: { at: [0.72, -2.55], yaw: PI, exit: [0.72, -1.9], lift: 0, uses: ["station_printer"] },
      bench: { at: [2.6, -2.48], yaw: PI, exit: [2.2, -1.75], lift: 0, uses: ["bench", "start_boxes", "focus_drone"] },
      beanbag: { at: [3.55, -0.1], yaw: -PI * 0.2, exit: [1.15, -0.85], lift: 0.42, hop: 1.2, uses: ["shop_bean_bag"] },
      arlo: { at: [1.02, 0.7], yaw: 0.877, exit: [1.02, 0.7], lift: -0.43 },
      // The bed's head is on the left wall: his side is the one nearer the
      // front of the room, Ana's is nearer the back wall. `at` is where his feet lie; asleep, his head rests in the hollow of the long night pillow.
      bed: { at: [-0.12, 3.35], yaw: PI / 2, exit: [0.9, 3.1], lift: 1.73, hop: 0.5, uses: ["bed_double", "unlock_bed"] },
      // Sitting on the foot of the bed, legs over the edge.
      bedside: { at: [-0.42, 3.3], yaw: PI / 2, exit: [0.9, 3.1], lift: 0.745, hop: 0.45, uses: ["bed_double", "unlock_bed"] },
      center: { at: [1.1, 0.3], yaw: PI / 4, exit: [1.1, 0.3], lift: 0 },
    },
    views: {
      desk: { look: [-1.1, 1.7, -2.7], zoom: 1.0, tilt: 0 },
      bed: { look: [-2.0, 1.4, 2.1], zoom: 0.85, tilt: 0 },
      workshop: { look: [1.8, 1.6, -2.7], zoom: 0.95, tilt: 0 },
      top: TOP,
    },
    taps: {
      desk: { station: "desk", key: "working", label: "Working at his desk" },
      chair: { station: "desk", key: "working", label: "Working at his desk" },
      station_printer: { station: "printer", key: "printing", label: "Checking on the print" },
      bench: { station: "bench", key: "tinkering", label: "Tinkering at the bench" },
      start_boxes: { station: "bench", key: "tinkering", label: "Tinkering on a moving box" },
      station_woodshop: { station: "bench", key: "woodworking", label: "Hammering at the bench" },
      birdhouse_wip: { station: "bench", key: "woodworking", label: "Hammering at the bench" },
      shop_bean_bag: { station: "beanbag", key: "reading", label: "Reading in the bean bag" },
      bed_double: { station: "bedside", key: "reading", label: "Reading on the bed" },
      bed_day: { station: "bedside", key: "reading", label: "Reading on the bed" },
      unlock_bed: { station: "bedside", key: "reading", label: "Reading on the bed" },
      unlock_arlo_happy: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      unlock_arlo_low: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      arlo_cushion: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      arlo_blanket: { station: "arlo", key: "arlo", label: "Petting Arlo" },
    },
  },
  office: {
    hub: [0.4, 0.2],
    stations: {
      office_desk: { at: [-1.4, -2.44], yaw: PI, exit: [0.0, -1.5], lift: 0.06, hop: 0.75, pull: { node: "office_chair", by: [0, 1.0] }, uses: ["office_chair", "office_desk"] },
      // Side-on to the board so his marker hand reaches it and his face stays in view.
      whiteboard: { at: [-2.82, 1.0], yaw: 0, exit: [-2.3, 0.5], lift: 0, uses: ["whiteboard"] },
      coffee: { at: [3.7, -2.52], yaw: PI, exit: [3.7, -1.6], lift: 0, uses: ["coffee"] },
      meeting: { at: [0.34, 1.9], yaw: PI / 2, exit: [-0.66, 0.45], lift: 0.06, hop: 0.75, pull: { node: "meet_chair", by: [-1.0, 0] }, uses: ["meeting"] },
    },
    views: { top: TOP },
    taps: {
      office_desk: { station: "office_desk", key: "office_work", label: "Working at his desk" },
      office_chair: { station: "office_desk", key: "office_work", label: "Working at his desk" },
      whiteboard: { station: "whiteboard", key: "whiteboard", label: "Drawing on the whiteboard" },
      coffee: { station: "coffee", key: "coffee", label: "Getting a coffee" },
      meeting: { station: "meeting", key: "meeting", label: "Sitting at the meeting table" },
      meet_chair: { station: "meeting", key: "meeting", label: "Sitting at the meeting table" },
    },
  },
  // The car stays put and the street slides by. He sits on the seat, back
  // against the seat back, and rides the car's bounce.
  car: {
    hub: null,
    stations: { driver_seat: { at: [-0.33, 0.5], yaw: PI / 2, exit: [-0.33, 0.5], lift: 0.66 } },
    views: { top: TOP },
    taps: {},
  },
  // He goes round the path (TRACK below).
  park: {
    hub: null,
    stations: { track: { at: [2.9, 0.3], yaw: PI, exit: [3.4, 0.3], lift: 0 } },
    views: { top: TOP },
    taps: {},
  },
};

/** The park path: a circle he jogs or walks round (x, z centre and the radius of its centre line). */
export const TRACK = { x: 0.3, z: 0.3, r: 2.6 } as const;

/** Every station, whichever scene it's in. */
export const STATION_DEFS = Object.assign({}, ...Object.values(SCENES).map((s) => s.stations)) as Record<StationKey, StationDef>;

/** Things that only say what they are when tapped. */
export const TAP_NOTES: Record<string, string> = {
  window: "",
  shop_telescope: "His telescope, bought with parts.",
  shop_drone_shelf: "Drones he built during focus timers.",
  shop_fairy_lights: "Fairy lights, bought with parts.",
  maker_shelf: "Things he made, a finished task at a time.",
  book_shelf: "The shelf he built from ten tasks.",
  big_plant: "His plant. It perks up when the day goes well.",
  curtains: "Curtains: 2 focused hours.",
  rug: "The rug: 8 focused hours.",
  wall_art: "Three pictures: 50 focused hours.",
  wip_build: "Half built. Every task you finish adds to it.",
  focus_drone: "The drone he's building in focus time.",
  unlock_lamp: "His lamp: your first clean 25 minutes.",
  unlock_poster: "The Dash poster, from a good week.",
  poster_chart: "His progress chart. Bars only go up.",
  unlock_hoodie: "The Skydio hoodie, from your first day there.",
  unlock_shoes: "Running shoes, from a good week.",
  shoes_dusty: "Dusty shoes: not many steps lately.",
  nightstand: "The nightstand he built from five tasks.",
  photo: "A photo of the family.",
  slip_tired: "Coffee cups: a short night.",
  slip_hungry: "Takeout and an empty plate: no meal logged for a while.",
  slip_money: "Envelopes: money is waiting in Needs you.",
  mess_1: "Laundry: a focus habit was missed twice.",
  mess_2: "Mess: phone time is piling up.",
  park_arlo: "Arlo is out on his walk.",
  clock: "The office clock. It keeps the real time.",
  hover_drone: "A test drone, holding steady over its pad.",
  test_pad: "The landing pad for test flights.",
  sofa: "The office sofa.",
  desk_2: "A coworker's desk.",
  fountain: "The fountain in the middle of the park.",
  pond: "The duck pond.",
  duck_0: "Mama duck, keeping an eye on two ducklings.",
  duck_1: "A duckling.",
  duck_2: "The smallest duckling.",
  picnic: "A picnic under the apple tree.",
  bench: "A bench with a view of the pond.",
  tennis_ball: "Arlo's ball.",
  car: "On the road.",
};

// ---------------------------------------------------------------------------
// Sizes and clearances

/** The measured box of every piece, per scene. */
export const FOOTPRINTS = footprints as unknown as Record<SceneKey, Record<string, Box>>;

/** Floor, walls and rugs: he walks on or beside these, so lanes ignore them. */
const GROUND = /^(base|plank|tile|rug|skirt_|wall_|grass|path|road|sidewalk|curb|pond)/;
/** How wide he is when walking, arms swinging: half of it, from his centre line. */
export const WALK_HALF_WIDTH = 0.8;
const HIS_HEIGHT = 3.3;

/** Distance on the floor from the segment a-b to a box (0 when it passes over it). */
export function laneGap(a: Spot, b: Spot, box: Box): number {
  let best = Infinity;
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
  for (let i = 0; i <= steps; i += 1) {
    const x = a[0] + ((b[0] - a[0]) * i) / steps;
    const z = a[1] + ((b[1] - a[1]) * i) / steps;
    const dx = Math.max(box[0] - x, 0, x - box[3]);
    const dz = Math.max(box[2] - z, 0, z - box[5]);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

/** The open-floor legs of every walk in a scene: each station's exit to the hub. */
export function sceneLanes(scene: SceneKey): Array<{ station: StationKey; from: Spot; to: Spot }> {
  const def = SCENES[scene];
  if (!def.hub) return [];
  return (Object.entries(def.stations) as Array<[StationKey, StationDef]>).map(([station, s]) => ({ station, from: s.exit, to: def.hub! }));
}

/** Is this piece something he could walk into (not floor, not up on a wall)? */
export function isObstacle(name: string, box: Box): boolean {
  return !GROUND.test(name) && box[1] < HIS_HEIGHT && box[4] > 0.12;
}

// ---------------------------------------------------------------------------
// Rearranging (Decorate)

/** Pieces that can trade places, and the floor spots they can stand on. */
export type DecorItem = { name: string; label: string; /** Other nodes that show in its place and move with it. */ twins?: string[] };
export const DECOR_ITEMS: DecorItem[] = [
  { name: "big_plant", label: "Plant" },
  { name: "unlock_lamp", label: "Lamp" },
  { name: "shop_telescope", label: "Telescope" },
  { name: "made_stool", label: "Stool" },
  { name: "unlock_shoes", label: "Shoes", twins: ["shoes_dusty"] },
];
export const DECOR_SCENE: SceneKey = "room";
export const LAYOUT_EVENT = "mini.layout_set";

/** Where each moved piece's centre stands (x, z). A piece not named is at home. */
export type Layout = Record<string, Spot>;

const centre = (box: Box): Spot => [(box[0] + box[3]) / 2, (box[2] + box[5]) / 2];
const shifted = (box: Box, to: Spot): Box => {
  const [cx, cz] = centre(box);
  const dx = to[0] - cx;
  const dz = to[1] - cz;
  return [box[0] + dx, box[1], box[2] + dz, box[3] + dx, box[4], box[5] + dz];
};
const overlap = (a: Box, b: Box, pad: number) =>
  a[0] < b[3] + pad && b[0] < a[3] + pad && a[1] < b[4] && b[1] < a[4] && a[2] < b[5] + pad && b[2] < a[5] + pad;

/** Where a decor piece's centre is at home. */
export function decorHome(name: string): Spot {
  return centre(FOOTPRINTS[DECOR_SCENE][name]!);
}

/** How far a piece has moved from home (x, z), for the 3D room. */
export function decorOffset(name: string, layout: Layout): Spot {
  const home = decorHome(name);
  const at = layout[name] ?? home;
  return [at[0] - home[0], at[1] - home[1]];
}

/** Spare floor nothing stands on by default. */
const SPARE_SPOTS: Array<{ id: string; at: Spot }> = [
  { id: "front_corner", at: [4.4, 4.42] },
  { id: "by_nightstand", at: [-4.1, -2.35] },
];

/** The spots pieces can stand on: every decor piece's home, plus the spare floor. */
export function decorSpots(): Array<{ id: string; at: Spot }> {
  return [...DECOR_ITEMS.map((item) => ({ id: item.name, at: decorHome(item.name) })), ...SPARE_SPOTS];
}

/** The day's clutter (cups, laundry, envelopes): it gives way to furniture, see clutterHidden. */
const CLUTTER = /^(slip_|mess_)/;

/** Clutter pieces ("mess_2/sock") a moved piece now stands on: the room leaves those out. */
export function clutterHidden(layout: Layout): string[] {
  const all = FOOTPRINTS[DECOR_SCENE];
  const out: string[] = [];
  for (const item of DECOR_ITEMS) {
    const at = layout[item.name];
    if (!at) continue;
    const box = shifted(all[item.name]!, at);
    for (const [name, other] of Object.entries(all)) if (CLUTTER.test(name) && overlap(box, other, GAP)) out.push(name);
  }
  return out;
}

// Inside the two walls, out to the open edges of the floor.
const ROOM_FLOOR: Box = [-4.6, 0, -4.6, 5.2, 0, 5.2];
const GAP = 0.04;

/**
 * Why an arrangement can't be (null when it's fine): a piece off the floor
 * plan, inside another piece, or in a lane he walks. Checked against every
 * piece of the room, shown or not, so nothing can ever end up inside
 * something that appears later.
 */
export function layoutProblem(layout: Layout): string | null {
  const all = FOOTPRINTS[DECOR_SCENE];
  const movable = new Set(DECOR_ITEMS.flatMap((i) => [i.name, ...(i.twins ?? [])]));
  const placed = DECOR_ITEMS.map((item) => {
    const boxes = [item.name, ...(item.twins ?? [])].map((n) => all[n]).filter((b): b is Box => Boolean(b));
    const at = layout[item.name];
    const home = decorHome(item.name);
    return { item, moved: Boolean(at), boxes: at ? boxes.map((b) => shifted(b, [centre(b)[0] + at[0] - home[0], centre(b)[1] + at[1] - home[1]])) : boxes };
  });
  for (const name of Object.keys(layout)) if (!DECOR_ITEMS.some((i) => i.name === name)) return `${name} can't be moved.`;
  // A piece at home is where the art put it (checked there by the Blender
  // audit); only moved pieces are tested, by their whole box, which errs on
  // the side of saying no.
  for (const { item, boxes, moved } of placed) {
    if (!moved) continue;
    for (const box of boxes) {
      if (box[0] < ROOM_FLOOR[0] || box[3] > ROOM_FLOOR[3] || box[2] < ROOM_FLOOR[2] || box[5] > ROOM_FLOOR[5]) return `No room for the ${item.label.toLowerCase()} there.`;
      for (const [name, other] of Object.entries(all)) {
        if (movable.has(name) || GROUND.test(name) || CLUTTER.test(name)) continue;
        if (overlap(box, other, GAP)) return `No room for the ${item.label.toLowerCase()} there.`;
      }
      for (const other of placed) {
        if (other.item === item) continue;
        if (other.boxes.some((b) => overlap(box, b, GAP))) return `The ${item.label.toLowerCase()} and the ${other.item.label.toLowerCase()} would overlap.`;
      }
      if (box[4] > 0.12) {
        const def = SCENES[DECOR_SCENE];
        for (const lane of sceneLanes(DECOR_SCENE)) {
          if (laneGap(lane.from, lane.to, box) < WALK_HALF_WIDTH) return `The ${item.label.toLowerCase()} would be in his way.`;
        }
        for (const s of Object.values(def.stations)) {
          if (laneGap(s.at, s.exit, box) < WALK_HALF_WIDTH) return `The ${item.label.toLowerCase()} would be in his way.`;
        }
      }
    }
  }
  return null;
}

/** The arrangement after putting `name` on `spot`: whatever stood there takes the place `name` left. */
export function moveDecor(layout: Layout, name: string, spot: Spot): Layout {
  const here = layout[name] ?? decorHome(name);
  const next: Layout = { ...layout, [name]: spot };
  for (const item of DECOR_ITEMS) {
    if (item.name === name) continue;
    const at = layout[item.name] ?? decorHome(item.name);
    if (Math.hypot(at[0] - spot[0], at[1] - spot[1]) < 0.01) next[item.name] = here;
  }
  // Pieces back at home drop out, so the saved arrangement stays small.
  for (const item of DECOR_ITEMS) {
    const at = next[item.name];
    const home = decorHome(item.name);
    if (at && Math.hypot(at[0] - home[0], at[1] - home[1]) < 0.01) delete next[item.name];
  }
  return next;
}

/** The spots `name` could go to now (trading with whatever stands there). */
export function decorChoices(layout: Layout, name: string): Array<{ id: string; at: Spot }> {
  const here = layout[name] ?? decorHome(name);
  return decorSpots().filter(
    (spot) => Math.hypot(spot.at[0] - here[0], spot.at[1] - here[1]) > 0.01 && layoutProblem(moveDecor(layout, name, spot.at)) === null,
  );
}

/** The newest saved arrangement that still holds up (rules or art may have changed since). */
export function layoutFromEvents(events: Array<{ meta: unknown }>): Layout {
  for (const event of events) {
    const raw = (event.meta as { layout?: unknown } | null)?.layout;
    if (!raw || typeof raw !== "object") continue;
    const layout: Layout = {};
    for (const [name, at] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(at) && at.length === 2 && at.every((n) => typeof n === "number" && Number.isFinite(n))) layout[name] = [at[0] as number, at[1] as number];
    }
    return layoutProblem(layout) === null ? layout : {};
  }
  return {};
}
