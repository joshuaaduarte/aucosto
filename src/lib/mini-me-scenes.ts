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
//
// Home is five rooms (Josh, 2026-12-25: "I should have more than one room") on
// one floor plan (HOME_PLAN; Josh, 2026-12-28: "look like an actual apartment put
// together"), one GLB each plus the hall that joins them. The room on screen is
// live; the ones round it are drawn as still neighbours (apartment.ts). He goes
// between them by their doors, or by the stairs between the living room and the
// loft (wayIn).

import type { ActivityKey, HomeRoom, SceneKey, StationKey } from "@/lib/mini-me-routine";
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
  /** A second floor point after that, to get round a corner of the furniture. */
  via?: Spot;
  /** Lift when sitting (bean bag, bed edge) or lying. */
  lift: number;
  /** He hops on and off seats instead of sliding through them: how high the hop goes. */
  hop?: number;
  /** A chair at a desk or table: it slides back with him so his legs come out from under before he gets up. */
  pull?: { node: string; by: Spot };
  /** The pieces he's meant to touch here (his seat, the desk he reaches over). */
  uses?: string[];
};

export type ViewKey = "desk" | "bed" | "workshop" | "sofa" | "stairs" | "stove" | "table" | "closet" | "mirror" | "top";
export type ViewDef = { look: readonly [number, number, number]; zoom: number; tilt: number };
export type TapStation = { station: StationKey; key: ActivityKey; label: string };

export type SceneDef = {
  /** The open floor each walk passes through (null where he doesn't walk between stations). */
  hub: Spot | null;
  /** Where he comes in and goes out, on the open edge of the floor. */
  door?: Spot;
  /** Steps he climbs on his way to the loft (living room) or comes up by (loft): x, z and height. */
  stairs?: ReadonlyArray<readonly [number, number, number]>;
  well?: ReadonlyArray<readonly [number, number, number]>;
  stations: Partial<Record<StationKey, StationDef>>;
  views: Partial<Record<ViewKey, ViewDef>>;
  /** Pieces you can tap to send him over. */
  taps: Record<string, TapStation>;
};

/**
 * Where each part of the home stands: its middle (x, floor height, z), from
 * the middle of the living room. This is the floor plan of Josh's real
 * apartment, turned so its open side faces you (Josh, 2026-12-28: "compare it
 * to what I have"), so check it against the plan before moving a room:
 * the living room is at the front with the balcony off its front edge and the
 * front door on its right; its stairs climb the wall it shares with the bedroom.
 * Behind it, one long room: dining on the left, the galley kitchen on the right,
 * with the loft right above. The bedroom is on the left, the walk-in closet
 * behind it, and a little hall off the dining area leads to it and the bathroom.
 */
export type HomePart = HomeRoom | "hall";
export const HOME_PLAN: Record<HomePart, readonly [number, number, number]> = {
  living: [0, 0, 0],
  hall: [0, 0, 0],
  kitchen: [0, 0, -8.2],
  loft: [0, 5.2, -8.2],
  bedroom: [-10.2, 0, 0],
  bath: [-7.8, 0, -8.2],
};
/** In the whole-home view the loft is lifted off, like the top floor of a doll's house, so the kitchen under it shows. */
export const LOFT_LIFT = 5.5;
/** Which rooms show round each one. A room that would stand between it and you, or on top of it, is left out. */
export const NEIGHBOURS: Record<HomeRoom, readonly HomeRoom[]> = {
  living: ["loft", "kitchen"],
  kitchen: ["living"],
  loft: ["living", "kitchen"],
  bedroom: ["bath"],
  bath: ["bedroom"],
};
/** The tops of the inner walls: left off wherever you look over a room into the next one. */
export const WALL_TOPS = /^high_/;
/** Things that hang on those tops (and the door frames), left off with them. */
export const ON_WALL_TOPS = new Set(["wall_art", "bath_mirror", "bt_lights", "bt_towels", "bd_stars", "door_trims"]);

const TOP: ViewDef = { look: [0, 0, 0], zoom: 0.1, tilt: 1 };
const PI = Math.PI;

export const SCENES: Record<SceneKey, SceneDef> = {
  // The apartment, laid out like Josh's real one (its address stays out of the code; the plan is HOME_PLAN).
  // Each room has walls on the left and at the back, and is open toward you.
  living: {
    hub: [-1.0, 1.7],
    // Past the end of the sofa, from the dining area.
    door: [-1.12, -4.6],
    // Up the stairs to the loft: along the left wall, a step at a time.
    stairs: [[-1.5, 2.2, 0], [-2.6, 2.4, 0], [-3.18, 1.75, 0], [-3.18, 1.3, 0.42], [-3.18, -4.3, 5.2], [-3.18, -5.2, 5.2]],
    stations: {
      // The camp chair he starts with and the sofa: same spot, same seat height.
      sofa: { at: [1.05, 0.16], yaw: 0, exit: [1.05, 1.9], lift: 0.27, hop: 0.9, uses: ["sofa_start", "lr_sofa"] },
      beanbag: { at: [-0.2, 3.42], yaw: PI * 0.25, exit: [-0.5, 1.9], lift: 0.36, hop: 1.2, uses: ["shop_bean_bag"] },
      arlo: { at: [1.35, 2.0], yaw: 1.166, exit: [1.35, 2.0], lift: -0.43 },
      center: { at: [0.5, 1.75], yaw: PI / 4, exit: [0.5, 1.75], lift: 0 },
      floor: { at: [0.5, 1.75], yaw: PI / 4, exit: [0.5, 1.75], lift: -0.43 },
    },
    views: {
      sofa: { look: [1.4, 1.4, 0.4], zoom: 0.95, tilt: 0 },
      stairs: { look: [-2.4, 2.8, -1.0], zoom: 0.7, tilt: 0 },
      top: TOP,
    },
    taps: {
      sofa_start: { station: "sofa", key: "relaxing", label: "Taking a breather" },
      lr_sofa: { station: "sofa", key: "relaxing", label: "On the sofa" },
      lr_table: { station: "sofa", key: "reading", label: "Reading on the sofa" },
      shop_bean_bag: { station: "beanbag", key: "reading", label: "Reading in the bean bag" },
      unlock_arlo_happy: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      unlock_arlo_low: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      arlo_cushion: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      arlo_blanket: { station: "arlo", key: "arlo", label: "Petting Arlo" },
      rug: { station: "center", key: "stretching", label: "Stretching" },
    },
  },
  loft: {
    hub: [1.1, -0.9],
    // The top of the stairs, at the end of the banister.
    door: [-3.18, 2.0],
    well: [[-3.18, 3.0, 0], [-3.18, 2.0, 0]],
    stations: {
      // Square to the desk: he sits at the front of the chair with his legs under the desk.
      desk: { at: [-1.4, -2.84], yaw: PI, exit: [0.0, -1.75], lift: 0.06, hop: 0.75, pull: { node: "chair", by: [0, 1.0] }, uses: ["chair", "desk"] },
      printer: { at: [0.72, -2.55], yaw: PI, exit: [0.72, -1.9], lift: 0, uses: ["station_printer"] },
      bench: { at: [2.6, -2.48], yaw: PI, exit: [2.2, -1.75], lift: 0, uses: ["bench", "start_boxes", "focus_drone"] },
    },
    views: {
      desk: { look: [-1.1, 1.7, -2.7], zoom: 1.0, tilt: 0 },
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
    },
  },
  kitchen: {
    hub: [1.2, -0.4],
    // In from the living room.
    door: [-1.12, 2.8],
    stations: {
      // Turned a little from the counter, so his face shows while he works.
      stove: { at: [3.25, -2.55], yaw: PI - 0.75, exit: [3.25, -1.7], lift: 0, uses: ["stove", "pan", "pot_soup", "counters", "counter_tops", "microwave"] },
      brew: { at: [2.35, -2.55], yaw: PI - 0.75, exit: [2.35, -1.7], lift: 0, uses: ["counters", "counter_tops", "coffee_maker", "kt_table", "kt_chair_two"] },
      // At the half wall, looking out over the living room.
      sink: { at: [5.3, 0.45], yaw: 0.25, exit: [5.0, -0.4], lift: 0, uses: ["counters", "counter_tops", "sink", "kt_runner"] },
      table: { at: [-2.56, -2.6], yaw: PI / 2, exit: [-3.2, -0.9], lift: 0.06, hop: 0.75, pull: { node: "eat_chair", by: [-0.75, 0] }, uses: ["eat_chair", "table_start", "kt_table", "place"] },
    },
    views: {
      stove: { look: [3.0, 1.9, -2.4], zoom: 0.95, tilt: 0 },
      table: { look: [-1.6, 1.5, -2.4], zoom: 0.95, tilt: 0 },
      top: TOP,
    },
    taps: {
      stove: { station: "stove", key: "cooking", label: "Cooking" },
      pan: { station: "stove", key: "cooking", label: "Cooking" },
      pot_soup: { station: "stove", key: "cooking", label: "Cooking" },
      sink: { station: "sink", key: "dishes", label: "Doing the dishes" },
      coffee_maker: { station: "brew", key: "brewing", label: "Making coffee" },
      table_start: { station: "table", key: "eating", label: "Having a bite" },
      kt_table: { station: "table", key: "eating", label: "Having a bite" },
      place: { station: "table", key: "eating", label: "Having a bite" },
      eat_chair: { station: "table", key: "eating", label: "Having a bite" },
    },
  },
  bedroom: {
    hub: [1.7, -0.9],
    // The door to the little hall, in the back wall.
    door: [3.95, -3.25],
    stations: {
      // The bed's head is on the left wall: his side is the one nearer the
      // front of the room, Ana's is nearer the back wall. `at` is where his feet lie; asleep, his head rests in the hollow of the long night pillow.
      bed: { at: [-0.12, 3.35], yaw: PI / 2, exit: [1.3, 3.1], lift: 1.73, hop: 0.5, uses: ["bed_double", "unlock_bed"] },
      // Sitting on the foot of the bed, legs over the edge.
      bedside: { at: [-0.42, 3.3], yaw: PI / 2, exit: [1.3, 3.1], lift: 0.745, hop: 0.45, uses: ["bed_double", "unlock_bed"] },
      // In the doorway of the walk-in closet.
      closet: { at: [-2.4, -4.4], yaw: PI + 0.6, exit: [-1.9, -2.5], lift: 0, uses: ["closet", "closet_rail"] },
    },
    views: {
      bed: { look: [-2.0, 1.4, 2.1], zoom: 0.85, tilt: 0 },
      closet: { look: [-2.0, 2.0, -3.6], zoom: 0.95, tilt: 0 },
      top: TOP,
    },
    taps: {
      bed_double: { station: "bedside", key: "reading", label: "Reading on the bed" },
      bed_day: { station: "bedside", key: "reading", label: "Reading on the bed" },
      unlock_bed: { station: "bedside", key: "reading", label: "Reading on the bed" },
      closet: { station: "closet", key: "dressing", label: "Picking something to wear" },
      closet_rail: { station: "closet", key: "dressing", label: "Picking something to wear" },
    },
  },
  bath: {
    hub: [0.75, 0.0],
    door: [0.6, 1.5],
    stations: {
      basin: { at: [-0.2, 0.15], yaw: -PI / 2 + 0.85, exit: [0.4, 0.15], lift: 0, uses: ["vanity", "basin", "brush_cup"] },
      // Behind the drawn curtain: only the steam shows.
      shower: { at: [0.4, -3.3], yaw: 0, exit: [0.7, -1.2], lift: 0.2, hop: 1.3, uses: ["tub", "shower_shut", "shower_open"] },
    },
    views: {
      mirror: { look: [-0.9, 2.1, 0.0], zoom: 0.95, tilt: 0 },
      top: TOP,
    },
    taps: {
      vanity: { station: "basin", key: "brushing", label: "Brushing his teeth" },
      basin: { station: "basin", key: "brushing", label: "Brushing his teeth" },
      brush_cup: { station: "basin", key: "brushing", label: "Brushing his teeth" },
      slip_teeth: { station: "basin", key: "brushing", label: "Brushing his teeth" },
      tub: { station: "shower", key: "showering", label: "In the shower" },
      shower_open: { station: "shower", key: "showering", label: "In the shower" },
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
  wall_art: "Pictures up the stairs: 50 focused hours.",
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
  slider: "The balcony. The fresh air is free.",
  front_door: "The front door.",
  balcony: "The balcony. The fresh air is free.",
  balcony_pot: "Something green on the balcony.",
  wall_heater: "The wall heater. It ticks when it warms up.",
  stairs: "Up to the loft, where he works.",
  banister: "Up to the loft, where he works.",
  stairwell: "Look down: the living room.",
  window_side: "The other loft window. Good light until about four.",
  bar_top: "The half wall behind the sink. From here he can see the living room.",
  kt_stools: "Two stools at the bar, from days you logged a meal.",
  lr_toys: "Arlo's toy basket, from days you moved.",
  lr_table: "The coffee table, from days you moved.",
  lr_console: "The record player, from days you moved.",
  kt_kettle: "The kettle, from days you logged a meal.",
  kt_herbs: "Herbs on the bar, from days you logged a meal.",
  kt_runner: "The kitchen runner, from days you logged a meal.",
  kt_shelf: "The spice shelf, from days you logged a meal.",
  kt_mixer: "The mixer, from days you logged a meal.",
  fridge: "Mostly eggs and leftovers.",
  microwave: "The microwave.",
  bd_rug: "A soft rug, from nights of 7 hours.",
  bd_dresser: "The dresser, from nights of 7 hours.",
  bd_mirror: "The tall mirror, from nights of 7 hours.",
  bd_stars: "Stars over the bed, from nights of 7 hours.",
  bt_mat: "The bath mat, from days you brushed.",
  bt_towels: "Good towels, from days you brushed.",
  bt_plant: "A fern that likes steam, from days you brushed.",
  bt_lights: "Mirror lights, from days you brushed.",
  bath_mirror: "He checks his hair. It's fine.",
  rubber_duck: "The duck was there when he moved in.",
  toilet: "Give him a minute.",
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
const GROUND = /^(base|plank|tile|floor_|rug|bd_rug|bt_mat|kt_runner|skirt_|wall_|high_|door_trims|closet_base|grass|path|road|sidewalk|curb|pond)/;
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

/** The open-floor legs of every walk in a scene: each station's exit to the hub, and the hub to the door. */
export function sceneLanes(scene: SceneKey): Array<{ station: StationKey | "door"; from: Spot; to: Spot }> {
  const def = SCENES[scene];
  if (!def.hub) return [];
  const lanes: Array<{ station: StationKey | "door"; from: Spot; to: Spot }> = (Object.entries(def.stations) as Array<[StationKey, StationDef]>).flatMap(
    ([station, s]) =>
      s.via
        ? [
            { station, from: s.exit, to: s.via },
            { station, from: s.via, to: def.hub! },
          ]
        : [{ station, from: s.exit, to: def.hub! }],
  );
  if (def.door) lanes.push({ station: "door", from: def.door, to: def.hub });
  return lanes;
}

/** A way in or out: floor points with a height, from outside to the open floor. */
export type WayPoint = readonly [x: number, z: number, y: number];
/** How he comes into a room: over the top step into the loft, down the stairs from it, else by the door. */
export function wayIn(scene: SceneKey, from: SceneKey | null): WayPoint[] {
  const def = SCENES[scene];
  if (!def.hub) return [];
  if (def.well) return [...def.well];
  if (def.stairs && from === "loft") return [...def.stairs].reverse();
  return def.door ? [[def.door[0], def.door[1], 0]] : [];
}
/** How he leaves for another room: the way in, backwards. */
export function wayOut(scene: SceneKey, to: SceneKey): WayPoint[] {
  return wayIn(scene, to).reverse();
}

/** Is this piece something he could walk into (not floor, not up on a wall)? */
export function isObstacle(name: string, box: Box): boolean {
  return !GROUND.test(name) && box[1] < HIS_HEIGHT && box[4] > 0.12;
}

// ---------------------------------------------------------------------------
// Rearranging (Decorate)

/** Pieces that can trade places within their room, and the floor spots they can stand on. */
export type DecorItem = { name: string; label: string; scene: SceneKey; /** Other nodes that show in its place and move with it. */ twins?: string[] };
export const DECOR_ITEMS: DecorItem[] = [
  { name: "big_plant", label: "Plant", scene: "living" },
  { name: "unlock_shoes", label: "Shoes", scene: "living", twins: ["shoes_dusty"] },
  { name: "unlock_lamp", label: "Lamp", scene: "loft" },
  { name: "shop_telescope", label: "Telescope", scene: "loft" },
  { name: "made_stool", label: "Stool", scene: "loft" },
];
const sceneOf = (name: string): SceneKey => DECOR_ITEMS.find((item) => item.name === name)?.scene ?? "living";
const itemsIn = (scene: SceneKey) => DECOR_ITEMS.filter((item) => item.scene === scene);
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
  return centre(FOOTPRINTS[sceneOf(name)][name]!);
}

/** How far a piece has moved from home (x, z), for the 3D room. */
export function decorOffset(name: string, layout: Layout): Spot {
  const home = decorHome(name);
  const at = layout[name] ?? home;
  return [at[0] - home[0], at[1] - home[1]];
}

/** Spare floor nothing stands on by default. */
const SPARE_SPOTS: Array<{ id: string; at: Spot; scene: SceneKey }> = [
  { id: "living_corner", at: [2.6, -2.6], scene: "living" },
  { id: "living_front", at: [0.6, -2.4], scene: "living" },
  { id: "loft_left", at: [3.6, 1.6], scene: "loft" },
  { id: "loft_front", at: [5.9, 1.5], scene: "loft" },
];

/** The spots a room's pieces can stand on: every movable piece's home, plus the spare floor. */
export function decorSpots(scene: SceneKey): Array<{ id: string; at: Spot }> {
  return [
    ...itemsIn(scene).map((item) => ({ id: item.name, at: decorHome(item.name) })),
    ...SPARE_SPOTS.filter((spot) => spot.scene === scene).map(({ id, at }) => ({ id, at })),
  ];
}

/** The day's clutter (cups, laundry, envelopes): it gives way to furniture, see clutterHidden. */
const CLUTTER = /^(slip_|mess_)/;

/** Clutter pieces ("mess_2/sock") a moved piece now stands on: the room leaves those out. */
export function clutterHidden(layout: Layout, scene: SceneKey): string[] {
  const all = FOOTPRINTS[scene];
  const out: string[] = [];
  for (const item of itemsIn(scene)) {
    const at = layout[item.name];
    if (!at) continue;
    const box = shifted(all[item.name]!, at);
    for (const [name, other] of Object.entries(all)) if (CLUTTER.test(name) && overlap(box, other, GAP)) out.push(name);
  }
  return out;
}

// Inside the two walls, out to the open edges of the floor.
const ROOM_FLOOR: Partial<Record<SceneKey, Box>> = { living: [-4.6, 0, -5, 5, 0, 5], loft: [-4.6, 0, -4.6, 7, 0, 2.6] };
const GAP = 0.04;

/**
 * Why an arrangement can't be (null when it's fine): a piece off the floor
 * plan, inside another piece, or in a lane he walks. Checked against every
 * piece of the room, shown or not, so nothing can ever end up inside
 * something that appears later.
 */
export function layoutProblem(layout: Layout): string | null {
  for (const name of Object.keys(layout)) if (!DECOR_ITEMS.some((i) => i.name === name)) return `${name} can't be moved.`;
  for (const scene of new Set(DECOR_ITEMS.map((i) => i.scene))) {
    const problem = roomProblem(layout, scene);
    if (problem) return problem;
  }
  return null;
}

function roomProblem(layout: Layout, scene: SceneKey): string | null {
  const all = FOOTPRINTS[scene];
  const floor = ROOM_FLOOR[scene]!;
  const items = itemsIn(scene);
  const movable = new Set(items.flatMap((i) => [i.name, ...(i.twins ?? [])]));
  const placed = items.map((item) => {
    const boxes = [item.name, ...(item.twins ?? [])].map((n) => all[n]).filter((b): b is Box => Boolean(b));
    const at = layout[item.name];
    const home = decorHome(item.name);
    return { item, moved: Boolean(at), boxes: at ? boxes.map((b) => shifted(b, [centre(b)[0] + at[0] - home[0], centre(b)[1] + at[1] - home[1]])) : boxes };
  });
  // A piece at home is where the art put it (checked there by the Blender
  // audit); only moved pieces are tested, by their whole box, which errs on
  // the side of saying no.
  for (const { item, boxes, moved } of placed) {
    if (!moved) continue;
    for (const box of boxes) {
      if (box[0] < floor[0] || box[3] > floor[3] || box[2] < floor[2] || box[5] > floor[5]) return `No room for the ${item.label.toLowerCase()} there.`;
      for (const [name, other] of Object.entries(all)) {
        if (movable.has(name) || GROUND.test(name) || CLUTTER.test(name)) continue;
        if (overlap(box, other, GAP)) return `No room for the ${item.label.toLowerCase()} there.`;
      }
      for (const other of placed) {
        if (other.item === item) continue;
        if (other.boxes.some((b) => overlap(box, b, GAP))) return `The ${item.label.toLowerCase()} and the ${other.item.label.toLowerCase()} would overlap.`;
      }
      if (box[4] > 0.12) {
        const def = SCENES[scene];
        for (const lane of sceneLanes(scene)) {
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
  for (const item of itemsIn(sceneOf(name))) {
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
  return decorSpots(sceneOf(name)).filter(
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
