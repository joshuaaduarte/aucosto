// The live 3D room on Mini Josh's page. Loads the room and the model for
// his mood (both made in Blender, public/mini-me/), shows only the pieces
// the day calls for (src/lib/mini-me-look.ts roomPieces), lights the room
// by mood and hour, and lets you turn it. He lives in it: he walks between
// his stations and works at each one (the loop comes from
// src/lib/mini-me-routine.ts; where the stations are and how each activity
// poses him is here). Ana shares the double bed: she reads on her side by
// day and sleeps there at night. His model is rigged in Blender: arms and legs hang
// from named pivots and hand-held props are named nodes. Loaded on his page
// only, so three.js never reaches Today's bundle.

import * as THREE from "three";
import { SWITCHABLE_PIECES, type RoomLight } from "@/lib/mini-me-look";
import { closeStage, copyOf, readArt, stageFor } from "./room-stage";
import { dressSurfaces } from "./room-surfaces";
import type { BuildKey, BuildPlace } from "@/lib/mini-me-earning";
import { loadNeighbour, paintSky, restNeighbours, shellsOf } from "./apartment";
import { arrived, axes, behindWall, between, eye, floorAt, foldsAway, FOV, hitBox, HOME_BOUNDS, PLACE_BOUNDS, ray, wallsOf, type Bounds, type Vec, type View } from "@/lib/mini-me-camera";
import { sceneLife } from "./scene-life";
import { HOME_ROOMS, STATION_SCENE, isHomeRoom, type HomeRoom, type Activity, type ActivityKey, type AnaActivity, type FitKey, type SceneKey, type StationKey } from "@/lib/mini-me-routine";
import { handTools, ThoughtBubble } from "./room-props";
import {
  DECOR_ITEMS,
  GLASS_ABOVE,
  HOME_PLAN,
  LEADS_TO,
  NEIGHBOURS,
  ON_WALL_TOPS,
  SCENES,
  STATION_DEFS,
  TAP_NOTES,
  TRACK,
  WALL_TOPS,
  clutterHidden,
  decorChoices,
  decorHome,
  decorOffset,
  moveDecor,
  wayIn,
  wayOut,
  type Layout,
  type Spot,
  type StationDef,
} from "@/lib/mini-me-scenes";

export type LiveRoomOptions = {
  /** The place: a room of his apartment, the office, his car or the park (one GLB each). */
  scene: SceneKey;
  /** What he's wearing: colours swapped on his clothes. */
  outfit: FitKey;
  /** Which model of him (a file in public/mini-me/, without the ending). */
  josh: string;
  pieces: string[];
  light: RoomLight;
  /** Animate him; off when the person asks for reduced motion (he stays at the first station). */
  motion: boolean;
  /** What he does, in order; he walks from one to the next and loops, room to room. */
  cycle: Activity[];
  /** Which step of it he's on. */
  startIndex?: number;
  /** He walks in from another room (by the door or the stairs) instead of already being there. */
  arriveFrom?: SceneKey | null;
  /** False when you're looking at a room he isn't in: it shows without him. */
  here?: boolean;
  /** Something you called him over for: he does that first. */
  call?: Activity | null;
  /** He's doing it without you and minds: 1 = he keeps looking round for you, 2 = an app is open on your phone. */
  alone?: 0 | 1 | 2;
  /** He has walked out toward the room of step `index`. */
  onLeave?: (index: number) => void;
  /** Ana, in their bedroom: her model and what she's doing (reading on her side of the bed, or asleep). */
  anaModel?: string | null;
  ana?: AnaActivity | null;
  /** Where the movable pieces stand ; pieces not named are at home. */
  layout?: Layout;
  /** The piece he's half way through building: it grows, where it is built, as tasks get done. */
  wip?: { build: BuildKey; place: BuildPlace; pct: number } | null;
  /** Pieces that were just opened: the camera goes to them and they pop into place. */
  reveal?: string[];
  /** The whole home on screen, from further off; `scene` is still the room that's live. */
  whole?: boolean;
  /** Every room's pieces, for the rooms round this one (default: `pieces`). */
  homePieces?: string[];
  /** The room a present waits in. */
  present?: HomeRoom | null;
  /** The view, kept from room to room (see Rig). */
  rig: Rig;
  /** Told what he's doing now ("Working at his desk"), or null while he walks. */
  onActivity?: (label: string | null) => void;
};

/** What the camera is on when nobody has hold of it: him, the whole room, or straight down. */
export type Aim = "him" | "all" | "above";
/**
 * The camera, shared by every room of a visit so that going between them never
 * jumps. `free` = the person has moved it: it stays exactly where they leave it.
 * Otherwise it eases to `aim` by itself. `place` = where `view` was last in.
 */
export type Rig = { view: View | null; free: boolean; aim: Aim; place: SceneKey | "home" | null };

/** What a tap landed on: words to show, and whether it asks to flip day and night. */
export type TapResult = { message: string; peek?: boolean; present?: boolean; call?: Activity; /** Another room, seen from here. */ room?: HomeRoom } | null;

export type LiveRoomHandle = {
  /** Go straight to where the camera is aimed (`swing` = from a little to the side, on the first look). */
  snap: (swing?: boolean) => void;
  /** The camera is on its way somewhere by itself. */
  gliding: () => boolean;
  /** Start the camera toward another room (or the whole home) while that one is made ready. */
  headFor: (to: HomeRoom | "home") => void;
  /** What's under a point of the picture (-1..1), on the floor plan, and which room it's in. */
  under: (x: number, y: number) => { at: Vec; room: HomeRoom | null };
  /** How far off the usual views of a room and of the whole home are, how far back you can go, and how far the view can wander. */
  reach: () => { room: number; home: number; farthest: number; bounds: Bounds };
  /** Left and right are swapped on the picture (-1), or not (1). */
  side: 1 | -1;
  /** A tap at x, y in -1..1 (centre 0, up positive): he, Ana and Arlo react, things send him over. */
  tap: (x: number, y: number, ms: number) => TapResult;
  /** Rearranging: whether this place has pieces to move, and turning the mode on and off. */
  canDecorate: boolean;
  setDecorate: (on: boolean) => void;
  /** A tap while rearranging: picks a piece, or moves the picked piece to the ring tapped (then `layout` is the new arrangement to save). */
  decorTap: (x: number, y: number) => { message: string; layout?: Layout };
  /** Draw now and hand back the picture (a JPEG data URL). */
  snapshot: () => string;
  /** Where each room's name goes on the picture, as shares of it (0..1 from the top left). */
  names: () => Array<{ room: HomeRoom; x: number; y: number }>;
  resize: (width: number, height: number) => void;
  /** Draw at a share of the full size (1 = every pixel): less while the view moves on a slow graphics card. */
  sharpness: (scale: number) => void;
  /** Move him on to `ms` and draw one frame. */
  frame: (ms: number) => void;
  /** Done with this room. `keep` when another follows on the same canvas. */
  dispose: (keep?: boolean) => void;
};

/** Leaving the page: give the graphics memory back. */
export function leaveHome(canvas: HTMLCanvasElement) {
  restNeighbours();
  closeStage(canvas);
}

// Blender's Z-up room in three's Y-up: (x, y, z) -> (x, z, -y). He faces
// +Z when yaw is 0.
const LAMP = new THREE.Vector3(4.4, 3.15, -4.0);
const FAIRY = new THREE.Vector3(0, 5.0, -4.0);
const BENCH = new THREE.Vector3(2.6, 2.2, -3.4);
const MONITOR = new THREE.Vector3(-1.4, 2.0, -3.3);
const PRINTER = new THREE.Vector3(0.72, 1.6, -3.5);
const LOOK_AT = new THREE.Vector3(0.2, 1.9, 0);
/** The open floor each walk passes through, per place (the list of places is src/lib/mini-me-scenes.ts). */
const v2 = (s: Spot) => new THREE.Vector2(s[0], s[1]);
const HUBS: Record<string, THREE.Vector2> = Object.fromEntries(
  Object.entries(SCENES).flatMap(([key, def]) => (def.hub ? [[key, v2(def.hub)]] : [])),
);

/** Desk seats that turn: with his back to you, he swings round in them to look for you. */
const SWIVELS = new Set<StationKey>(["desk", "office_desk"]);
/** How far round, in radians; his neck does the rest. */
const SWIVEL = 1.55;

type Station = Omit<StationDef, "at" | "exit" | "via" | "pull" | "uses"> & {
  at: THREE.Vector2;
  exit: THREE.Vector2;
  via?: THREE.Vector2;
  pull?: { node: string; by: THREE.Vector2 };
};

const STATIONS = Object.fromEntries(
  Object.entries(STATION_DEFS).map(([key, s]) => [
    key,
    { yaw: s.yaw, lift: s.lift, hop: s.hop, at: v2(s.at), exit: v2(s.exit), via: s.via ? v2(s.via) : undefined, pull: s.pull ? { node: s.pull.node, by: v2(s.pull.by) } : undefined },
  ]),
) as Record<StationKey, Station>;

/** Lamps built into a place: where, colour, how strong at night, how far they reach, and the piece they need. */
const PLACE_LAMPS: Partial<Record<SceneKey, Array<[at: [number, number, number], colour: string, power: number, reach: number, needs?: string]>>> = {
  living: [
    [[1.4, 5.6, 1.2], "#FFD9A6", 30, 13],
    [[-4.2, 1.2, 2.4], "#FF9C5A", 4, 4],
  ],
  loft: [[[1.0, 5.8, 1.0], "#FFDDB0", 9, 11]],
  kitchen: [
    [[-0.8, 4.2, -1.2], "#FFD39A", 20, 11],
    [[3.25, 3.0, -3.0], "#FFE3B8", 5, 5],
  ],
  bedroom: [[[-3.6, 2.6, -0.6], "#FFC98A", 9, 9]],
  bath: [
    [[0.4, 4.6, -0.6], "#FFE9CC", 12, 9],
    [[-1.2, 4.4, 0.1], "#FFDFA8", 8, 6, "bt_lights"],
  ],
  office: [
    [[-4.1, 2.35, 4.5], "#FFC978", 14, 9],
    [[-3.9, 4.4, -2.45], "#FFCB8A", 5, 5],
  ],
  park: [
    [[4.1, 3.0, -1.35], "#FFCF8A", 26, 11],
    [[0.3, 1.7, 0.3], "#BFE4FF", 7, 6],
  ],
};
/** Where the window is: sky light falls in from there. */
const WINDOWS: Partial<Record<SceneKey, [number, number, number]>> = {
  living: [1.6, 3.0, 4.2],
  loft: [-1.3, 3.8, -3.4],
  kitchen: [6.4, 3.0, 0.6],
  bedroom: [-3.4, 4.0, 2.1],
  office: [-1.3, 3.6, -3.6],
};
/** Where a room's name stands on the whole home: open floor, clear of the walls in front (x, z). */
const NAME_SPOT: Record<HomeRoom, [number, number]> = { living: [1.2, 3.4], loft: [2.0, 0.6], kitchen: [1.0, 0.9], bedroom: [1.8, 2.6], bath: [0.4, 0.8] };
const ON_TRACK = new Set<ActivityKey>(["jogging", "walking", "walking_arlo"]);

/** Clothes: material colours per fit (materials named in Blender). */
const FITS: Record<FitKey, Record<string, string>> = {
  everyday: {},
  pjs: { jacket: "#9DB8E3", cord: "#F4F4F0", hoodie: "#9DB8E3", string: "#F4F4F0", jeans: "#9DB8E3", cuff: "#F4F4F0", shoe: "#F2A7B8", sole: "#F2A7B8" },
  workout: { jacket: "#E8644A", cord: "#2B2F38", hoodie: "#F4F4F0", jeans: "#2B2F38", cuff: "#2B2F38", shoe: "#5BC0EB", sole: "#F4F4F0" },
  denim: { jacket: "#6F93C4", cord: "#F1EEE8" },
  flannel: { jacket: "#5D8A5B", cord: "#3E5E3E", hoodie: "#F2EBDD" },
  varsity: { jacket: "#B23A3A", cord: "#F2E6C9", hoodie: "#F2E6C9" },
  suit: { jacket: "#2E3B55", cord: "#1F2840", hoodie: "#FFFFFF", jeans: "#2E3B55", cuff: "#2E3B55", shoe: "#3A2A22", sole: "#2B1D16" },
};

/** The light at each time of day: sky and floor bounce, the soft key, and the window light. */
type Lighting = {
  above: string;
  below: string;
  fill: number;
  key: string;
  keyPower: number;
  beam: string;
  beamPower: number;
  beamFrom: [number, number, number];
  beamAt: [number, number, number];
};
const LIGHTS: Record<RoomLight["time"], Lighting> = {
  dawn: { above: "#F3DDE6", below: "#B98F78", fill: 0.8, key: "#FFD9C4", keyPower: 0.95, beam: "#FFB27A", beamPower: 2.3, beamFrom: [11, 5.2, 3.5], beamAt: [-4.6, 2.9, 0.4] },
  day: { above: "#F4F6FF", below: "#C39A74", fill: 0.85, key: "#FFF1DC", keyPower: 1.25, beam: "#FFE9BF", beamPower: 2.4, beamFrom: [9, 9, 4.5], beamAt: [-3.6, 1.0, 0.6] },
  golden: { above: "#F0D6C4", below: "#A9785A", fill: 0.7, key: "#FFD0A0", keyPower: 0.95, beam: "#FF9A4A", beamPower: 3.2, beamFrom: [11, 4.2, 5.5], beamAt: [-4.6, 3.0, -0.6] },
  night: { above: "#8C97D0", below: "#4A3F4C", fill: 0.68, key: "#A9B4E6", keyPower: 0.5, beam: "#8FA9FF", beamPower: 0.9, beamFrom: [10, 7, 3], beamAt: [-4.4, 2.4, 0.4] },
};

/** Ana's spots on her side of the bed (x, z), and how high she sits or lies. */
const ANA_SPOT: Record<AnaActivity, { at: THREE.Vector2; yaw: number; lift: number }> = {
  reading: { at: new THREE.Vector2(-1.9, 0.85), yaw: Math.PI / 2, lift: 0.78 },
  sleeping: { at: new THREE.Vector2(-0.2, 0.85), yaw: Math.PI / 2, lift: 1.46 },
};

/** Where a half-built piece stands while he works on it: on the printer's plate, or the back of the bench. */
const WIP_SPOT: Record<"printer" | "woodshop", { on: string; at: [number, number, number]; scale: number }> = {
  printer: { on: "station_printer", at: [0, 1.215, 0.14], scale: 0.72 },
  woodshop: { on: "bench", at: [0.66, 1.285, -0.12], scale: 0.62 },
};

const WALK_SPEED = 1.7; // room units per second
/** The camera's distance from the middle of the whole home, on a wide picture. */
const HOME_FAR = 56;
/** How high the camera looks from by itself, in radians up from the floor. */
const RISE = { room: 0.57, home: 0.62, above: 1.52 };
/** How fast it gets where it's going by itself, and how fast a wall folds (shares per second). */
const GLIDE = 4.5;
const FOLD = 13;
/** Shadows are drawn again this often while the view moves (ms). */
const SHADOWS_EVERY = 30;

/** How long he stays at a thing you sent him to, in seconds. */
const VISIT_SECONDS = 16;

/** Joint angles for one moment. Arms/legs: x swings forward (negative), z out to the side. */
type Pose = {
  armLx: number;
  armLz: number;
  armRx: number;
  armRz: number;
  legL: number;
  legR: number;
  head: number;
  /** Head turned to the side (a glance over his shoulder). */
  turn: number;
  lie: number;
  bob: number;
};

const REST: Pose = { armLx: 0, armLz: -0.06, armRx: 0, armRz: 0.06, legL: 0, legR: 0, head: 0, turn: 0, lie: 0, bob: 0 };

function poseFor(key: ActivityKey, t: number): Pose {
  const p = { ...REST };
  const sin = Math.sin;
  switch (key) {
    case "working": // sitting at the desk, typing
      p.legL = p.legR = -1.2;
      p.armLx = -1.3 + 0.035 * sin(t * 13);
      p.armRx = -1.3 + 0.035 * sin(t * 13 + 2.2);
      p.armLz = 0.16;
      p.armRz = -0.16;
      p.head = 0.06 + 0.04 * sin(t * 0.5);
      p.turn = glance(t);
      break;
    case "printing": // watching the print, now and then reaching in
      p.armLx = -0.25;
      p.armRx = -0.95 - 0.35 * Math.max(0, sin(t * 0.9));
      p.armRz = -0.1;
      p.head = 0.18 + 0.05 * sin(t * 0.7);
      break;
    case "woodworking": {
      // hammering: a quick drop and a slower lift
      const c = (t * 1.6) % 1;
      const swing = c < 0.25 ? c / 0.25 : 1 - (c - 0.25) / 0.75;
      p.armLx = -1.36; // left hand resting on the bench
      p.armLz = 0.14;
      p.armRx = -2.3 + 0.85 * swing; // the hammer comes down onto the panel
      p.head = 0.22;
      break;
    }
    case "tinkering":
      // Hands just over the bench, either side of the drone.
      p.armLx = -1.42 + 0.05 * sin(t * 5);
      p.armRx = -1.42 + 0.05 * sin(t * 5 + 1.5);
      p.armLz = 0;
      p.armRz = 0;
      p.head = 0.25;
      break;
    case "reading": // in the bean bag, book up, a page now and then
      p.legL = p.legR = -1.38;
      // Both hands hold the book up at his chest, open toward his face; eyes down on the page.
      p.armLx = p.armRx = -1.35;
      p.armLz = 0.38;
      p.armRz = -0.38 + 0.12 * Math.max(0, sin(t * 0.6) - 0.9) * 10;
      p.head = 0.45 + 0.03 * sin(t * 0.35);
      break;
    case "arlo": // sitting on the floor by Arlo, petting him
      p.legL = p.legR = -1.5;
      p.armRx = -0.95 + 0.16 * sin(t * 3.2);
      p.armRz = 0.25;
      p.armLz = -0.35;
      p.head = 0.2;
      break;
    case "relaxing": // sunk into the sofa, a slow look about
      p.legL = p.legR = -1.3;
      p.armLx = p.armRx = -0.62;
      p.armLz = -0.1;
      p.armRz = 0.1;
      p.head = -0.04 + 0.04 * sin(t * 0.5);
      p.turn = 0.35 * sin(t * 0.32);
      break;
    case "meditating": // on the floor, hands on his knees, breathing slowly
      p.legL = p.legR = -1.5;
      p.armLx = p.armRx = -0.78;
      p.armLz = 0.1;
      p.armRz = -0.1;
      p.head = 0.2 + 0.03 * sin(t * 0.8);
      break;
    case "cooking": // one hand on the pan, one stirring, a look at how it's going
      p.armLx = -0.5;
      p.armLz = -0.2;
      p.armRx = -1.38 + 0.07 * sin(t * 4.2);
      p.armRz = -0.3 + 0.13 * sin(t * 4.2 + Math.PI / 2);
      p.head = 0.14 + 0.04 * sin(t * 0.8);
      p.turn = side(t);
      break;
    case "brewing": { // reaching for the machine, then a sip
      const sip = Math.max(0, sin(t * 0.55));
      p.armLx = -0.35;
      p.armRx = -1.25 - 0.22 * sip;
      p.armRz = -0.16;
      p.head = 0.1 - 0.12 * sip;
      p.turn = side(t + 3);
      break;
    }
    case "dishes": // both hands at the sink, scrubbing
      p.armLx = -1.24 + 0.04 * sin(t * 6);
      p.armRx = -1.24 + 0.07 * sin(t * 6 + 1.2);
      p.armLz = 0.1;
      p.armRz = -0.1 + 0.08 * sin(t * 6);
      p.head = 0.18;
      p.turn = -side(t);
      break;
    case "eating": { // seated, fork to mouth and back
      const bite = Math.max(0, sin(t * 1.5));
      p.legL = p.legR = -1.2;
      p.armLx = -1.3;
      p.armLz = 0.12;
      p.armRx = -1.32 - 0.2 * bite;
      p.armRz = -0.16 - 0.12 * bite;
      p.head = 0.14 - 0.08 * bite;
      break;
    }
    case "dressing": { // going along the rail
      const reach = sin(t * 1.1);
      p.armRx = -1.75 - 0.25 * Math.max(0, reach);
      p.armLx = -1.3 - 0.4 * Math.max(0, -reach);
      p.head = -0.06;
      p.turn = 0.2 * reach + side(t + 5);
      break;
    }
    case "brushing": // quick little strokes, then a look at you
      p.armLx = -0.2;
      p.armRx = -1.5 + 0.05 * sin(t * 15);
      p.armRz = -0.42 + 0.04 * sin(t * 15 + 1);
      p.head = 0.02 + 0.02 * sin(t * 15);
      p.turn = side(t);
      break;
    case "showering":
      p.armLx = p.armRx = -0.3;
      break;
    case "sleeping":
      p.lie = 1;
      p.head = 0.3; // chin tucked toward the covers, face to the room
      break;
    case "stretching": {
      // arms out wide, tipping side to side
      const side = sin(t * 1.3);
      p.armLz = -1.45 - 0.35 * side;
      p.armRz = 1.45 - 0.35 * side;
      p.head = -0.1;
      break;
    }
    case "waving":
      p.armRx = -0.35;
      p.armRz = 1.9 + 0.3 * sin(t * 9);
      p.head = -0.05;
      break;
    case "office_work":
      return poseFor("working", t);
    case "whiteboard": // drawing, then stepping back to look
      // The wall is on his left: marker arm straight out to the board, moving as he draws.
      p.armLz = -1.6 + 0.1 * sin(t * 2.5);
      p.armLx = 0.12 * sin(t * 4);
      p.turn = -0.85;
      p.head = -0.03;
      break;
    case "coffee": // mug held up
      p.armRx = -1.5 + 0.2 * Math.max(0, sin(t * 0.8));
      p.armRz = -0.1;
      p.head = 0.05;
      break;
    case "meeting": // sitting, talking with his hands now and then
      // Legs under the table, hands over it.
      p.legL = p.legR = -1.2;
      p.armLx = -1.37 - 0.2 * Math.max(0, sin(t * 1.7));
      p.armRx = -1.37 - 0.2 * Math.max(0, sin(t * 1.7 + 1));
      p.armLz = 0.12;
      p.armRz = -0.12;
      p.head = 0.02 * sin(t * 2);
      break;
    case "driving":
      // Feet in the footwell, hands on the wheel. The bounce comes from the car itself.
      p.legL = p.legR = -1.1;
      p.armLx = p.armRx = -1.25;
      p.armLz = 0.3 + 0.05 * sin(t * 0.7);
      p.armRz = -0.3 + 0.05 * sin(t * 0.7);
      p.head = -0.02;
      break;
    case "jogging":
      return runPose(t * 12, 0.85);
    case "walking":
    case "walking_arlo":
      return walkPose(t * 7.5);
  }
  return p;
}

/** Standing at a counter he's turned a little to the room; every few seconds he looks right at you. */
function side(t: number): number {
  return -0.25 + 0.75 * glance(t + 4);
}

/** Now and then he looks back over his shoulder at you (his desk faces the wall). */
function glance(t: number): number {
  const c = t % 11;
  if (c < 6 || c > 9) return 0;
  const k = c < 6.6 ? (c - 6) / 0.6 : c > 8.4 ? (9 - c) / 0.6 : 1;
  return -1.05 * k * k * (3 - 2 * k);
}

const smooth = (k: number) => {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
};

function runPose(phase: number, swing: number): Pose {
  const s = Math.sin(phase);
  return {
    ...REST,
    legL: swing * s,
    legR: -swing * s,
    armLx: -0.6 - 0.7 * s,
    armRx: -0.6 + 0.7 * s,
    armLz: -0.15,
    armRz: 0.15,
    head: -0.05,
    bob: 0.16 * Math.abs(Math.cos(phase)),
  };
}

function walkPose(phase: number): Pose {
  const s = Math.sin(phase);
  return { ...REST, legL: 0.55 * s, legR: -0.55 * s, armLx: -0.4 * s, armRx: 0.4 * s, bob: 0.06 * Math.abs(Math.cos(phase)) };
}

function lerpPose(a: Pose, b: Pose, k: number): Pose {
  const out = { ...a };
  for (const key of Object.keys(a) as Array<keyof Pose>) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

/** A walk: floor points and, on stairs, how high each one is. */
type Route = { pts: THREE.Vector2[]; ys: number[] };
function makeRoute(points: Array<{ at: THREE.Vector2; y?: number }>): Route {
  // Drop points that repeat (center's exit is itself).
  const kept = points.filter((p, i) => i === 0 || p.at.distanceTo(points[i - 1]!.at) > 0.05);
  return { pts: kept.map((p) => p.at.clone()), ys: kept.map((p) => p.y ?? 0) };
}
const waypoint = (p: readonly [number, number, number]) => ({ at: new THREE.Vector2(p[0], p[1]), y: p[2] });

function routeBetween(from: StationKey, to: StationKey, hub: THREE.Vector2): Route {
  const a = STATIONS[from];
  const b = STATIONS[to];
  return makeRoute([a.at, a.exit, a.via, hub, b.via, b.exit, b.at].flatMap((at) => (at ? [{ at }] : [])));
}
/** Out of this room toward the next one: to the open floor, then the door or the stairs. */
function routeOut(from: StationKey, scene: SceneKey, to: SceneKey, hub: THREE.Vector2): Route {
  const a = STATIONS[from];
  return makeRoute([{ at: a.at }, { at: a.exit }, ...(a.via ? [{ at: a.via }] : []), { at: hub }, ...wayOut(scene, to).map(waypoint)]);
}
function routeIn(to: StationKey, scene: SceneKey, from: SceneKey, hub: THREE.Vector2): Route {
  const b = STATIONS[to];
  return makeRoute([...wayIn(scene, from).map(waypoint), { at: hub }, ...(b.via ? [{ at: b.via }] : []), { at: b.exit }, { at: b.at }]);
}

/**
 * A book or phone really held: it sits between the two hands, just above
 * them, turned so its pages or screen face the holder's eyes (we see its
 * back). `up` / `out` place its centre from the midpoint of the hands.
 */
const HOLD = {
  book: { up: 0.1, out: 0.28, tilt: 0.75 },
};
/** Things held in his right hand: where the handle's end is from the hand, and how it's tipped (his own space). */
const TOOL_GRIP: Partial<Record<ActivityKey, { at: [number, number, number]; tip: [number, number, number] }>> = {
  brushing: { at: [-0.06, 0.12, 0.2], tip: [0.35, 0, 0.35] },
  cooking: { at: [0, 0.14, 0.12], tip: [2.5, 0, 0] },
  brewing: { at: [0, 0.16, 0.14], tip: [0, 0, 0] },
  coffee: { at: [0, 0.16, 0.14], tip: [0, 0, 0] },
  eating: { at: [-0.04, 0.1, 0.14], tip: [-0.5, 0, 0.25] },
};
function holdTool(tool: THREE.Object3D | undefined, arm: THREE.Object3D, key: ActivityKey) {
  const grip = TOOL_GRIP[key];
  const hand = handOf(arm);
  const parent = tool?.parent;
  if (!tool || !tool.visible || !grip || !hand || !parent) return;
  parent.updateWorldMatrix(true, true);
  hand.getWorldPosition(holdA);
  parent.worldToLocal(holdA);
  tool.position.set(holdA.x + grip.at[0], holdA.y + grip.at[1], holdA.z + grip.at[2]);
  tool.rotation.set(...grip.tip);
}
const handOf = (arm: THREE.Object3D | undefined) => arm?.children.find((c) => c.name.startsWith("hand")) ?? arm;
const holdA = new THREE.Vector3();
const holdB = new THREE.Vector3();
function holdProp(prop: THREE.Object3D | undefined, armL: THREE.Object3D | undefined, armR: THREE.Object3D | undefined, how: { up: number; out: number; tilt: number }) {
  const parent = prop?.parent;
  const l = handOf(armL);
  const r = handOf(armR);
  if (!prop || !parent || !l || !r || !prop.visible) return;
  parent.updateWorldMatrix(true, true);
  l.getWorldPosition(holdA);
  r.getWorldPosition(holdB);
  parent.worldToLocal(holdA.add(holdB).multiplyScalar(0.5));
  prop.position.set(holdA.x, holdA.y + how.up, holdA.z + how.out);
  prop.rotation.set(how.tilt, Math.PI, 0);
}

/** In bed they lie flat on their backs, head on the pillow. */
const LIE_ANGLE = Math.PI / 2;

/**
 * Asleep, the head rests on the pillow and the body lies lower, on the mattress: a head this big
 * is more than twice as deep as the chest, so lying dead flat would leave the body in mid-air.
 * The head (and any long hair) is raised by this much from the body, which keeps the neck in the head.
 */
const SLEEP_DROP = { josh: 0.75, ana: 0.74 };

/** What moves with the head when the body drops: the head itself and hair that hangs from it. */
function headParts(root: THREE.Object3D, head: THREE.Object3D | undefined): Array<[THREE.Object3D, number]> {
  const out: Array<[THREE.Object3D, number]> = [];
  if (head) out.push([head, head.position.z]);
  root.traverse((node) => {
    if (node.name.startsWith("hair") && node.parent === head?.parent) out.push([node, node.position.z]);
  });
  return out;
}

/** Meshes under the covers (the legs): hidden while asleep so the duvet lies over them, not through them. */
function coveredMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let p: THREE.Object3D | null = node; p; p = p.parent) {
      if (/^leg_[lr]_pivot$/.test(p.name)) {
        out.push(mesh);
        return;
      }
    }
  });
  return out;
}

// Rooms come and go as he moves about: keep the files in memory once they're here.
THREE.Cache.enabled = true;

/** Read a room's file ahead of going there. */
export function warmRoom(scene: SceneKey) {
  readArt(scene).catch(() => {});
}

/**
 * The piece he's building, part way there: solid up to where it's got to, with
 * a faint outline of the rest. Flat-pack furniture grows where it will stand;
 * prints and woodwork grow on the printer's plate or the bench.
 */
function growBuild(room: THREE.Object3D, wip: NonNullable<LiveRoomOptions["wip"]>, renderer: THREE.WebGLRenderer): { dispose: () => void } | null {
  const piece = room.getObjectByName(wip.build);
  if (!piece || piece.visible) return null;
  const spot = wip.place === "flatpack" ? null : WIP_SPOT[wip.place];
  const holder = spot ? room.getObjectByName(spot.on) : piece.parent;
  if (!holder || !holder.visible) return null;
  const made: THREE.Material[] = [];
  const cutAt = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const copy = (look: (m: THREE.Material) => THREE.Material) => {
    const clone = piece.clone(true);
    clone.name = "wip_build";
    clone.visible = true;
    if (spot) {
      clone.position.set(...spot.at);
      clone.scale.multiplyScalar(spot.scale);
      clone.rotation.y += wip.place === "woodshop" ? 0.5 : 0;
    }
    clone.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Parts that only show on a finished piece (the plants on the shelf) come with it.
      const material = look(mesh.material as THREE.Material);
      made.push(material);
      mesh.material = material;
    });
    holder.add(clone);
    return clone;
  };
  const solid = copy((m) => {
    const c = m.clone();
    c.clippingPlanes = [cutAt];
    c.clipShadows = true;
    c.side = THREE.DoubleSide;
    return c;
  });
  const ghost = new THREE.MeshBasicMaterial({ color: "#FFF6E8", transparent: true, opacity: 0.16, depthWrite: false });
  const rest = copy(() => ghost.clone());
  ghost.dispose();
  rest.traverse((node) => {
    node.castShadow = node.receiveShadow = false;
    node.renderOrder = 2;
  });
  for (const name of ["plant_ok_1", "plant_ok_2", "plant_wilt_1", "plant_wilt_2"]) {
    for (const c of [solid, rest]) c.getObjectByName(name)?.removeFromParent();
  }
  // The printer's usual glowing bit gives its place to the real thing.
  if (wip.place === "printer") {
    const stand = holder.getObjectByName("printing");
    if (stand) stand.visible = false;
  }
  renderer.localClippingEnabled = true;
  room.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(solid);
  cutAt.constant = box.min.y + (box.max.y - box.min.y) * Math.max(0.06, Math.min(1, wip.pct / 100));
  return { dispose: () => made.forEach((m) => m.dispose()) };
}

/** Paper bits thrown up over something new. */
class Party {
  centre = new THREE.Vector3();
  top = 0;
  /** The camera is on it. */
  look = true;
  private bits: THREE.InstancedMesh;
  private seeds: Array<{ out: number; up: number; turn: number; spin: number; size: number }>;
  private spot = new THREE.Object3D();
  constructor(parent: THREE.Object3D) {
    const colours = ["#E8644A", "#F6D37A", "#4FA596", "#7FA8DB", "#F2A7B8"];
    // Spread evenly by the golden angle, so no throw of the dice looks lopsided.
    this.seeds = Array.from({ length: 70 }, (_, i) => ({
      turn: i * 2.39996,
      out: 0.7 + ((i * 7) % 11) / 7,
      up: 3.4 + ((i * 5) % 13) / 6,
      spin: 4 + ((i * 3) % 7),
      size: 0.75 + ((i * 11) % 5) / 8,
    }));
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.012, 0.17), new THREE.MeshBasicMaterial(), this.seeds.length);
    this.seeds.forEach((_, i) => this.bits.setColorAt(i, new THREE.Color(colours[i % colours.length])));
    this.bits.frustumCulled = false;
    this.bits.visible = false;
    this.bits.raycast = () => {};
    parent.add(this.bits);
  }
  /** t = seconds since the pop. */
  frame(t: number) {
    this.bits.visible = t >= 0 && t < 2.6;
    if (!this.bits.visible) return;
    const from = Math.min(this.top, 3.2);
    this.seeds.forEach((s, i) => {
      const drag = 1 - Math.exp(-t * 1.6);
      const y = from + s.up * drag * 0.62 - 1.5 * t * t * 0.55;
      const fade = Math.max(0.001, Math.min(1, (2.6 - t) / 0.5)) * s.size * (y > 0.08 ? 1 : 0.001);
      this.spot.position.set(this.centre.x + Math.cos(s.turn) * s.out * drag * 1.5, Math.max(0.08, y), this.centre.z + Math.sin(s.turn) * s.out * drag * 1.5);
      this.spot.rotation.set(t * s.spin, s.turn, t * s.spin * 0.7);
      this.spot.scale.setScalar(fade);
      this.spot.updateMatrix();
      this.bits.setMatrixAt(i, this.spot.matrix);
    });
    this.bits.instanceMatrix.needsUpdate = true;
  }
}

export async function buildLiveRoom(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  opts: LiveRoomOptions,
): Promise<LiveRoomHandle> {
  const { light } = opts;
  const cycle: Activity[] = opts.cycle.length > 0 ? opts.cycle : [{ key: "waving", station: "center", label: "", seconds: 30 }];
  const here = opts.here !== false;
  const { renderer, reflections, picture, hold } = stageFor(canvas);
  const now = renderer.getSize(new THREE.Vector2());
  // Setting the size wipes the canvas, and the room before may still be on it.
  if (now.x !== width || now.y !== height) {
    renderer.setSize(width, height, false);
    picture.resize();
  }
  renderer.toneMappingExposure = 1.0 - light.dim * 0.25;
  picture.setFinish({ exposure: 1 - light.dim * 0.12, shade: 1, glow: 0.35, vibrance: 0.96 - light.dim * 0.22 });

  const scene = new THREE.Scene();
  scene.environment = reflections;
  scene.environmentIntensity = (light.night ? 0.22 : 0.34) * (1 - light.dim * 0.35);

  const atHome = isHomeRoom(opts.scene);
  const inLoft = opts.scene === "loft";
  const homeRoom = isHomeRoom(opts.scene) ? opts.scene : null;
  const whole = Boolean(opts.whole) && homeRoom !== null;
  /** His home is drawn the other way round from the art (HOME_PLAN), so what you touch and where things show turn round too. */
  const side = homeRoom ? -1 : 1;
  /** The rest of the home: all of it stands round this room, and what's in the way folds (see folds). */
  const around: readonly HomeRoom[] = homeRoom ? HOME_ROOMS.filter((r) => r !== homeRoom) : [];
  /** The ones near enough to light it. */
  const lit: readonly HomeRoom[] = homeRoom && !whole ? NEIGHBOURS[homeRoom] : around;
  /** The one over it that shows as glass, so it stays on its stairs without hiding this room. */
  const glass = homeRoom && !whole ? GLASS_ABOVE[homeRoom] : undefined;
  /** From this room's middle to another part of the home. */
  const planFrom = homeRoom ? HOME_PLAN[homeRoom] : ([0, 0, 0] as const);
  const away = (part: keyof typeof HOME_PLAN) => new THREE.Vector3(HOME_PLAN[part][0] - planFrom[0], HOME_PLAN[part][1] - planFrom[1], HOME_PLAN[part][2] - planFrom[2]);
  const inBedroom = opts.scene === "bedroom";
  const anaAt = (inBedroom || around.includes("bedroom")) && opts.anaModel && opts.ana ? opts.ana : null;
  const [room, josh, ana] = await Promise.all([
    copyOf(opts.scene),
    copyOf(opts.josh),
    anaAt && opts.anaModel ? copyOf(opts.anaModel).catch(() => null) : Promise.resolve(null),
  ]);

  const pivot = new THREE.Group();
  scene.add(pivot);
  pivot.add(room);
  josh.rotation.order = "YXZ";
  pivot.add(josh);
  const hers = new THREE.Group();
  if (ana) {
    ana.rotation.order = "YXZ";
    if (!inBedroom) hers.position.copy(away("bedroom"));
    hers.add(ana);
    pivot.add(hers);
  }

  // Show only what the day calls for.
  const shown = new Set(opts.pieces);
  if (opts.present && opts.present !== opts.scene) shown.delete("gift_box");
  const switchable = new Set<string>(SWITCHABLE_PIECES);
  const named = new Map<string, THREE.Object3D>();
  // Josh first, so his joints win over same-named nodes in the room (Arlo has a "head").
  for (const root of [josh, room, ...(ana ? [ana] : [])]) {
    root.traverse((node) => {
      if (switchable.has(node.name)) node.visible = shown.has(node.name);
      // The whole home is looked into over its inner walls.
      if (whole && root === room && (WALL_TOPS.test(node.name) || ON_WALL_TOPS.has(node.name))) node.visible = false;
      if (node.name === "sun") node.visible = !light.night;
      if (node.name === "moon") node.visible = light.night;
      if (
        root !== ana &&
        /^(arm|leg)_[lr]_pivot$|^prop_|^head$|^sleep_duvet$|^shower_(open|shut)$|^eat_chair$|^sleep_(lump|flat)_(josh|ana)$|^bed_day$|^unlock_bed$|^chair$|^office_chair$|^meet_chair$|^park_arlo$|^scroll$|^car$|^wheel_/.test(node.name) &&
        !named.has(node.name)
      )
        named.set(node.name, node);
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const material = mesh.material as THREE.MeshStandardMaterial;
        paintSky(material, light);
        if (material?.name === "lens" || material?.name === "glass") mesh.castShadow = false;
      }
    });
  }
  const wip = atHome && opts.wip ? growBuild(room, opts.wip, renderer) : null;
  // His clothes for the moment.
  const fit = FITS[opts.outfit] ?? {};
  josh.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const colour = material?.name ? fit[material.name] : undefined;
    if (colour) material.color.set(colour);
  });
  // Heavy lids are his own skin; the darker paint they came with read as square patches.
  josh.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && node.name.startsWith("lid")) {
      const material = (mesh.material as THREE.MeshStandardMaterial).clone();
      material.color.setRGB(0.72, 0.37, 0.21);
      mesh.material = material;
      mesh.castShadow = mesh.receiveShadow = false;
    }
  });
  for (const root of [room, josh, ...(ana ? [ana] : [])]) dressSurfaces(root);
  const joint = (name: string) => named.get(name) ?? new THREE.Object3D();
  const armL = joint("arm_l_pivot");
  const armR = joint("arm_r_pivot");
  const legL = joint("leg_l_pivot");
  const legR = joint("leg_r_pivot");
  const headNode = joint("head");
  const headBase = headNode.rotation.x;
  const joshCovered = coveredMeshes(josh);
  const joshHeadParts = headParts(josh, named.get("head"));
  // His eyes (and their highlights) can drop to what he's holding.
  const eyes: Array<[THREE.Object3D, number]> = [];
  headNode.traverse((node) => {
    if (/^eye/.test(node.name)) eyes.push([node, node.position.y]);
  });
  let gaze = 0;
  let bodyHidden = false;
  const props: Partial<Record<ActivityKey, THREE.Object3D>> = {
    reading: joint("prop_book"),
    woodworking: joint("prop_hammer"),
  };
  joint("prop_phone").visible = false;
  // Small things in his hand that go with what he's doing (a toothbrush, a wooden spoon, a mug, a fork).
  const tools = handTools();
  for (const tool of Object.values(tools)) josh.add(tool);
  const bubble = new ThoughtBubble();
  scene.add(bubble.sprite);
  const showerOpen = joint("shower_open");
  const showerShut = joint("shower_shut");
  // The bed: made by day; while someone sleeps the duvet is pulled up, with a mound for each sleeper.
  const duvet = joint("sleep_duvet");
  const lumpJosh = joint("sleep_lump_josh");
  const lumpAna = joint("sleep_lump_ana");
  const flatJosh = joint("sleep_flat_josh");
  const flatAna = joint("sleep_flat_ana");
  const bedDay = joint("bed_day");
  const bedDressing = joint("unlock_bed");
  // Ana: her own joints, posed once for reading or sleeping.
  const anaJoints = new Map<string, THREE.Object3D>();
  ana?.traverse((node) => {
    if (/^(arm|leg)_[lr]_pivot$|^prop_|^head$/.test(node.name) && !anaJoints.has(node.name)) anaJoints.set(node.name, node);
  });
  const anaHead = anaJoints.get("head");
  const anaHeadBase = anaHead?.rotation.x ?? 0;
  if (ana && anaAt) {
    const spot = ANA_SPOT[anaAt];
    const p = poseFor(anaAt === "sleeping" ? "sleeping" : "reading", 0);
    if (anaAt === "reading") p.legL = p.legR = -1.5;
    ana.position.set(spot.at.x, 0.02 + spot.lift, spot.at.y);
    ana.rotation.y = spot.yaw;
    ana.rotation.x = -LIE_ANGLE * p.lie;
    if (anaAt === "sleeping") {
      for (const mesh of coveredMeshes(ana)) mesh.visible = false;
      for (const [node, z] of headParts(ana, anaHead)) {
        node.position.z = z + SLEEP_DROP.ana;
        // The hair that hangs to her shoulders is under her when she lies on it.
        if (node !== anaHead) node.visible = false;
      }
      // Her pyjama top.
      ana.traverse((node) => {
        const material = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (material?.name?.startsWith("ana_top")) material.color.set(material.name === "ana_top" ? "#F2B8C6" : "#E79DB0");
      });
    }
    anaJoints.get("arm_l_pivot")?.rotation.set(p.armLx, 0, p.armLz);
    anaJoints.get("arm_r_pivot")?.rotation.set(p.armRx, 0, p.armRz);
    anaJoints.get("leg_l_pivot")?.rotation.set(p.legL, 0, 0);
    anaJoints.get("leg_r_pivot")?.rotation.set(p.legR, 0, 0);
    if (anaHead) anaHead.rotation.x = anaHeadBase + p.head;
    const book = anaJoints.get("prop_book");
    if (book) book.visible = anaAt === "reading";
    const phone = anaJoints.get("prop_phone");
    if (phone) phone.visible = false;
    if (anaAt === "reading")
      anaHead?.traverse((node) => {
        if (/^eye/.test(node.name)) node.position.y -= 0.07;
      });
    if (anaAt === "reading") holdProp(book, anaJoints.get("arm_l_pivot"), anaJoints.get("arm_r_pivot"), HOLD.book);
  }
  const life = sceneLife(room);
  const dog = named.get("park_arlo") ?? null;
  const street = named.get("scroll") ?? null;
  const car = named.get("car") ?? null;
  const wheels = [...named.entries()].filter(([k]) => k.startsWith("wheel_")).map(([, v]) => v);
  const streetHome = street ? street.children.map((c) => c.position.x) : [];
  const streetScale = street ? street.children.map((c) => c.scale.x) : [];

  // Light: a soft key that shapes everything, plus sunlight (moonlight at
  // night) falling in through a window you don't see, both following the hour
  // and dimmer as he tires.
  const mood = LIGHTS[light.time];
  scene.add(new THREE.HemisphereLight(mood.above, mood.below, mood.fill * (1 - light.dim * 0.3)));
  const indoors = atHome || opts.scene === "office";
  /** The middle of the whole home, from this room's. */
  const homeMiddle = new THREE.Vector3(-1.5, 2.4, -4.2).sub(new THREE.Vector3(...planFrom));
  const shadowed = (colour: string, power: number, from: THREE.Vector3, size: number, near: number, wide = 8) => {
    const lamp = new THREE.DirectionalLight(colour, power);
    lamp.position.copy(from).setLength(20);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(size, size);
    Object.assign(lamp.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near, far: 34 });
    if (wide > 8) {
      // Over the whole home.
      lamp.position.setLength(45).add(homeMiddle);
      lamp.target.position.copy(homeMiddle);
      lamp.shadow.camera.far = 90;
      scene.add(lamp.target);
    }
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.03;
    lamp.shadow.radius = 5;
    scene.add(lamp);
    return lamp;
  };
  // Its shadow map starts just above the room, so the window frame below never darkens it.
  shadowed(mood.key, mood.keyPower * (indoors ? 1 : 1.5) * (1 - light.dim * 0.35), new THREE.Vector3(5, 13, 9), 2048, indoors && !whole ? 11.5 : 1, whole ? 23 : 8);
  // A little light from where you stand, so his face reads whichever way he turns.
  const near = new THREE.DirectionalLight(light.night ? "#C9CCEE" : "#FFF3E6", light.night ? 0.5 : 0.55);
  scene.add(near);
  if (indoors) {
    // A narrow beam from far off: it falls on this room and leaves the ones round it in plain light.
    const from = new THREE.Vector3(...mood.beamFrom).setLength(60);
    const beam = new THREE.SpotLight(mood.beam, whole ? 0 : mood.beamPower * (1 - light.dim * 0.75), 0, Math.atan(8.6 / 60), 0.25, 0);
    beam.position.copy(from);
    beam.castShadow = true;
    beam.shadow.mapSize.set(whole ? 16 : 2048, whole ? 16 : 2048);
    beam.shadow.camera.near = 40;
    beam.shadow.camera.far = 76;
    beam.shadow.bias = -0.0006;
    beam.shadow.normalBias = 0.03;
    beam.shadow.radius = 5;
    scene.add(beam);
    // The unseen window: a frame that only casts its shadow.
    const frame = new THREE.Group();
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const bar = (bw: number, bh: number, x: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.05), unseen);
      m.position.set(x, y, 0);
      m.castShadow = true;
      m.raycast = () => {};
      frame.add(m);
    };
    const [ww, wh] = [4.4, 5.0]; // the opening
    bar(20, 10, 0, wh / 2 + 5);
    bar(20, 10, 0, -wh / 2 - 5);
    bar(10, wh, -ww / 2 - 5, 0);
    bar(10, wh, ww / 2 + 5, 0);
    bar(0.24, wh, 0, 0);
    bar(ww, 0.2, 0, 0.5);
    const aim = new THREE.Vector3(...mood.beamAt);
    // A fifth of the way back to the light, and that much smaller, so the patch lands full size.
    frame.position.copy(aim).lerp(from, 0.2);
    frame.scale.setScalar(0.8);
    frame.lookAt(aim);
    scene.add(frame);
  }
  // The whole place rests on the page: a soft shadow under its base.
  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = shadowCanvas.height = 128;
  const ink = shadowCanvas.getContext("2d");
  if (ink) {
    const spread = ink.createRadialGradient(64, 64, 26, 64, 64, 64);
    const dark = light.night ? "8, 8, 26" : "70, 48, 34";
    spread.addColorStop(0, `rgba(${dark}, 0.5)`);
    spread.addColorStop(0.55, `rgba(${dark}, 0.2)`);
    spread.addColorStop(1, `rgba(${dark}, 0)`);
    ink.fillStyle = spread;
    ink.fillRect(0, 0, 128, 128);
  }
  const underTexture = new THREE.CanvasTexture(shadowCanvas);
  underTexture.colorSpace = THREE.SRGBColorSpace;
  const under = new THREE.Mesh(
    new THREE.PlaneGeometry(17.5, 17.5),
    new THREE.MeshBasicMaterial({ map: underTexture, transparent: true, depthWrite: false }),
  );
  under.rotation.x = -Math.PI / 2;
  if (homeRoom) {
    // As wide as the floor that shows (its middle and size on the floor plan).
    const floor = whole
      ? { x: -4, z: -3, w: 21, d: 19 }
      : homeRoom === "bedroom" || homeRoom === "bath"
        ? { x: -10, z: -4, w: 13, d: 17 }
        : { x: 1, z: -3.5, w: 13, d: 17 };
    under.scale.set((floor.w * 1.55) / 17.5, (floor.d * 1.6) / 17.5, 1);
    under.position.set(floor.x - planFrom[0], -0.99 - planFrom[1], floor.z - planFrom[2]);
  } else under.position.set(0.5, -0.95, 0.5);
  under.renderOrder = -1;
  scene.add(under);
  let lampLight: THREE.PointLight | null = null;
  // Window light falling in.
  const pane = WINDOWS[opts.scene];
  const windowLight = new THREE.PointLight(light.night ? "#7F8CD0" : "#CFE9FF", !pane ? 0 : light.night ? 2 : 6, 9, 1.6);
  if (pane) windowLight.position.set(...pane);
  scene.add(windowLight);
  if (inLoft && shown.has("unlock_lamp")) {
    const lamp = new THREE.PointLight("#FFC978", light.night || light.dim > 0.5 ? 14 : 4, 10, 1.6);
    lamp.position.copy(LAMP);
    scene.add(lamp);
    lampLight = lamp;
  }
  if (inLoft && !whole && shown.has("shop_fairy_lights")) {
    const fairy = new THREE.PointLight("#FFD889", light.night ? 10 : 3, 9, 1.8);
    fairy.position.copy(FAIRY);
    scene.add(fairy);
  }
  if (inLoft && !whole && (shown.has("focus_drone") || shown.has("station_woodshop"))) {
    const desk = new THREE.PointLight("#FFE1A0", 5, 5, 1.6);
    desk.position.copy(BENCH);
    scene.add(desk);
  }
  if ((inLoft && !whole) || opts.scene === "office") {
    const monitor = new THREE.PointLight("#9CD3FF", light.night ? 5 : 2, 4, 1.6);
    monitor.position.copy(opts.scene === "office" ? new THREE.Vector3(-1.4, 2.0, -3.5) : MONITOR);
    scene.add(monitor);
  }
  // Lamps that are part of the place: they take over as the daylight goes.
  const dusk = { dawn: 0.5, day: 0.15, golden: 0.5, night: 1 }[light.time];
  for (const [at, colour, power, reach, needs] of PLACE_LAMPS[opts.scene] ?? []) {
    if (needs && !shown.has(needs)) continue;
    const lamp = new THREE.PointLight(colour, power * dusk, reach, 1.5);
    lamp.position.set(...at);
    scene.add(lamp);
  }
  // The rooms round this one keep a lamp on when it's dark.
  if (dusk > 0.3)
    for (const part of lit) {
      if (part === glass) continue;
      const [bulb] = PLACE_LAMPS[part] ?? [];
      if (!bulb) continue;
      // The kitchen's hangs right under the loft: hung lower, it stays out of the gaps in the loft's floor.
      const under = part === "kitchen";
      if (under && inLoft && !whole) continue;
      const lamp = new THREE.PointLight(bulb[1], bulb[2] * dusk * (whole ? 2.4 : 0.9), Math.min(under ? 5 : 12, bulb[3]), 1.5);
      lamp.position.set(...bulb[0]).add(away(part));
      if (under) lamp.position.y -= 2.2;
      scene.add(lamp);
    }
  if (inLoft && !whole && shown.has("station_printer")) {
    const printer = new THREE.PointLight("#FF9A4D", 3, 2.5, 1.6);
    printer.position.copy(PRINTER);
    scene.add(printer);
  }
  // A shader is made for one number of lamps. The loft has the most, so the other rooms carry unlit
  // ones up to that number: then going from room to room never waits for new shaders.
  if (homeRoom) {
    const evening = dusk > 0.3;
    const loft = 3 + [shown.has("unlock_lamp"), shown.has("shop_fairy_lights"), shown.has("focus_drone") || shown.has("station_woodshop"), shown.has("station_printer")].filter(Boolean).length + (evening ? 2 : 0);
    let lamps = 0;
    scene.traverse((node) => {
      if ((node as THREE.PointLight).isPointLight) lamps += 1;
    });
    for (; lamps < Math.max(loft, evening ? 7 : 4); lamps += 1) scene.add(new THREE.PointLight("#000000", 0, 0.1));
  }

  const camera = new THREE.PerspectiveCamera(FOV, width / height, 2, 260);
  const { rig } = opts;
  let w = width;
  let h = height;
  let heading: HomeRoom | "home" | null = null;
  let party: Party | null = null;
  /** What the camera turns round when it isn't following him. */
  const middle = whole ? homeMiddle : LOOK_AT;
  const lookGoal = new THREE.Vector3();
  const himGoal = new THREE.Vector3();
  const shape = () => w / h;
  const tall = () => Math.max(0.6, shape());
  const homeDistance = () => HOME_FAR * Math.max(1, 1.3 / tall());
  const roomDistance = () => 25.4 * Math.max(1, 1.36 / tall());
  const closeDistance = () => 13.8 * Math.max(1, 1.1 / tall());
  /** Where the camera goes by itself: close on him so his face reads on a phone, back to show the room, or over it. */
  const goal = (): View => {
    const toPlan = (v: THREE.Vector3): Vec => [v.x + planFrom[0], v.y + planFrom[1], v.z + planFrom[2]];
    if (heading === "home" || (whole && !heading)) return { look: toPlan(lookGoal.copy(homeMiddle)), far: homeDistance(), yaw: 0, rise: RISE.home };
    if (heading) return { look: toPlan(lookGoal.copy(LOOK_AT).add(away(heading))), far: roomDistance(), yaw: 0, rise: RISE.room };
    // Stay inside the room so the frame never swings out past a wall.
    const inside = (x: number, y: number, z: number) => himGoal.set(Math.max(-2.6, Math.min(2.6, x)), y, Math.max(-2.8, Math.min(2.6, z)));
    if (party?.look) return { look: toPlan(inside(party.centre.x, Math.max(1.2, party.centre.y), party.centre.z)), far: closeDistance() * 0.8 + roomDistance() * 0.2, yaw: 0, rise: RISE.room };
    if (rig.aim === "above") return { look: toPlan(lookGoal.copy(middle)), far: roomDistance() * 0.95, yaw: 0, rise: RISE.above };
    if (rig.aim === "all") return { look: toPlan(lookGoal.copy(middle)), far: roomDistance(), yaw: 0, rise: RISE.room };
    return { look: toPlan(inside(josh.position.x, 1.75 + josh.position.y * 0.7, josh.position.z)), far: closeDistance(), yaw: 0, rise: RISE.room };
  };
  /** The view on screen (the shared one; before this room is up, where it will be). */
  const seen = () => rig.view ?? goal();
  const place = () => {
    const view = seen();
    const { ahead } = axes(view);
    camera.position.set(...eye(view)).sub(from0);
    camera.aspect = shape();
    // Nearer things need a nearer edge; far off, a farther one keeps edges crisp.
    camera.near = Math.max(0.4, Math.min(3, view.far * 0.12));
    camera.lookAt(camera.position.x + ahead[0], camera.position.y + ahead[1], camera.position.z + ahead[2]);
    camera.updateProjectionMatrix();
    near.position.set(-ahead[0], -ahead[1], -ahead[2]).multiplyScalar(20);
  };
  const from0 = new THREE.Vector3(...planFrom);
  /** Carrying on from the room before. */
  const carried = Boolean(homeRoom && opts.motion && rig.view && rig.place && (rig.place === "home" || isHomeRoom(rig.place)));

  // Whatever stands between you and the room folds down to the floor: its walls when you go round
  // behind them, other rooms when they're in front.
  const folds: Array<{ node: THREE.Object3D; away: (view: View, from: Vec) => boolean; now: number }> = [];
  const foldWalls = (part: SceneKey | "hall", shells: Array<{ wall: ReturnType<typeof wallsOf>[number]; node: THREE.Object3D }>) => {
    for (const { wall, node } of shells) folds.push({ node, away: (_, from) => behindWall(part, wall, from), now: 1 });
  };
  const foldRoom = (part: HomeRoom, node: THREE.Object3D) => {
    if (homeRoom && !whole && part !== glass) folds.push({ node, away: (view) => foldsAway(homeRoom, part, view.yaw), now: 1 });
  };
  foldWalls(opts.scene, shellsOf(room, opts.scene));
  if (ana && !inBedroom) foldRoom("bedroom", hers);
  /** k = 1 folds at once. */
  const fold = (k: number) => {
    const view = seen();
    const from = eye(view);
    let still = true;
    for (const f of folds) {
      const to = f.away(view, from) ? 0 : 1;
      if (f.now === to) continue;
      f.now += (to - f.now) * k;
      if (Math.abs(to - f.now) < 0.01) f.now = to;
      else still = false;
      f.node.visible = f.now > 0;
      f.node.scale.y = Math.max(0.001, f.now);
      shadowsAt = -1;
    }
    return still;
  };
  let folded = true;
  let shadowsAt = -1;

  /** The boxes of what's in the room, for finding what's under the cursor without going through every triangle. */
  let boxes: Array<{ node: THREE.Object3D; min: Vec; max: Vec }> | null = null;
  const boxesNow = () => {
    if (boxes) return boxes;
    let root: THREE.Object3D = room;
    while (root.children.length === 1 && root.children[0]!.children.length > 0) root = root.children[0]!;
    boxes = [];
    const box = new THREE.Box3();
    for (const node of root.children) {
      if (/^(shell_|base|plank|floor)/.test(node.name) || !node.visible) continue;
      box.setFromObject(node);
      if (box.isEmpty()) continue;
      boxes.push({ node, min: [box.min.x + planFrom[0], box.min.y + planFrom[1], box.min.z + planFrom[2]], max: [box.max.x + planFrom[0], box.max.y + planFrom[1], box.max.z + planFrom[2]] });
    }
    return boxes;
  };

  const raycaster = new THREE.Raycaster();
  const tapAt = new THREE.Vector2();

  // ---------------------------------------------------------------- his day
  let index = Math.max(0, Math.min(cycle.length - 1, opts.startIndex ?? 0));
  // What he starts on: what you called him over for, else his step of the day. A step in another room can't be drawn here.
  const calledFirst = opts.call && STATION_SCENE[opts.call.station] === opts.scene ? opts.call : null;
  const first: Activity = calledFirst ?? cycle[index]!;
  let walking: {
    route: THREE.Vector2[];
    ys: number[];
    leg: number;
    t: number;
    from: Activity;
    hopOff: boolean;
    hopOn: boolean;
    /** Set when this walk goes out of the room, to that step of his day. */
    leaving?: number;
  } | null = null;
  let gone = false;
  let since = -1; // ms the current activity (or walk) began; set on first frame
  let lastMs = -1;
  const pos = new THREE.Vector2().copy(STATIONS[first.station].at);
  let facing = STATIONS[first.station].yaw;
  let lift = STATIONS[first.station].lift;
  let pose: Pose = poseFor(first.key, 0);
  let lap = 0; // angle round the park path
  // What he's doing now: a step of his day, or a visit you sent him on.
  let act: Activity = first;
  let visit: Activity | null = null; // asked for by a tap, taken up when he's free
  let visiting = calledFirst !== null;
  // Little reactions to a tap.
  let waveUntil = -1;
  let anaUntil = -1;
  let petUntil = -1;
  let petNode: THREE.Object3D | null = null;
  let petBase = 0;
  if (dog) dog.visible = cycle.some((a) => a.key === "walking_arlo");

  // Chairs at desks: tucked in while he sits there, pulled back the rest of the time.
  const seats = new Map<StationKey, { node: THREE.Object3D; home: THREE.Vector3; turn: number; by: THREE.Vector2 }>();
  for (const [key, st] of Object.entries(STATIONS) as Array<[StationKey, Station]>) {
    const node = st.pull ? named.get(st.pull.node) : undefined;
    if (st.pull && node) seats.set(key, { node, home: node.position.clone(), turn: node.rotation.y, by: st.pull.by });
  }
  // Doing it without you: every so often he looks round for you, first just after the page opens.
  let aloneSince: number | null = null;
  /** Where he is in a look round: how far through (k), how much he's looking (at), and at a desk how far the chair has rolled and turned. */
  const lookRound = (ms: number): { k: number; at: number; roll: number; turn: number } | null => {
    if (!here || !opts.alone) return null;
    const desk = SWIVELS.has(act.station);
    const long = desk ? 6.4 : 4.2;
    const every = (opts.alone === 2 ? 4 : 9) + long;
    aloneSince ??= ms;
    const c = (((ms - aloneSince) / 1000 + (every - long) - 1.2) % every) - (every - long);
    if (c <= 0) return { k: 0, at: 0, roll: 0, turn: 0 };
    const over = (from: number, to: number) => smooth(Math.max(0, Math.min(1, (c - from) / (to - from))));
    const back = (from: number, to: number) => 1 - over(long - from, long - to);
    if (!desk) return { k: c / long, at: over(0, 0.6) * back(0.6, 0), roll: 0, turn: 0 };
    return { k: c / long, at: over(0.6, 1.5) * back(1.5, 0.6), roll: over(0, 0.7) * back(0.7, 0), turn: over(0.5, 1.5) * back(1.5, 0.5) };
  };
  /** k = 0 tucked in, 1 pulled back. */
  const slideSeat = (key: StationKey, k: number) => {
    const seat = seats.get(key);
    if (seat) seat.node.position.set(seat.home.x + seat.by.x * k, seat.home.y, seat.home.z + seat.by.y * k);
  };
  for (const key of seats.keys()) slideSeat(key, here && key === first.station ? 0 : 1);

  const showProps = (key: ActivityKey | null) => {
    for (const [k, node] of Object.entries(props)) if (node) node.visible = k === key;
    for (const [k, node] of Object.entries(tools)) node.visible = k === key;
    // The curtain is drawn while he's in there.
    const washing = here && key === "showering";
    showerShut.visible = washing;
    showerOpen.visible = !washing;
    josh.visible = here && !gone && !washing;
    const joshInBed = here && key === "sleeping" && act.station === "bed";
    duvet.visible = joshInBed || anaAt === "sleeping";
    lumpJosh.visible = joshInBed;
    lumpAna.visible = anaAt === "sleeping";
    // An empty side of the bed keeps its half of the duvet flat.
    flatJosh.visible = duvet.visible && !joshInBed;
    flatAna.visible = duvet.visible && anaAt !== "sleeping";
    bedDay.visible = !duvet.visible;
    bedDressing.visible = shown.has("unlock_bed") && !duvet.visible;
  };
  const hub = HUBS[opts.scene];
  const hops = (key: StationKey) => STATIONS[key].hop !== undefined && STATIONS[key].at.distanceTo(STATIONS[key].exit) > 0.05;
  if (here && opts.motion && opts.arriveFrom && hub) {
    // In by the door, or up or down the stairs.
    const route = routeIn(first.station, opts.scene, opts.arriveFrom, hub);
    pos.copy(route.pts[0]!);
    lift = route.ys[0]!;
    const next = route.pts[1] ?? route.pts[0]!;
    facing = Math.atan2(next.x - pos.x, next.y - pos.y);
    pose = { ...REST };
    for (const key of seats.keys()) slideSeat(key, 1);
    walking = { route: route.pts, ys: route.ys, leg: 0, t: 0, from: { key: "waving", station: first.station, label: "", seconds: 0 }, hopOff: false, hopOn: hops(first.station) };
    showProps(null);
    opts.onActivity?.(null);
  } else {
    showProps(first.key);
    opts.onActivity?.(act.label);
  }

  const turnToward = (target: number, k: number) => {
    let d = target - facing;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    facing += d * k;
  };

  const step = (ms: number) => {
    if (since < 0) since = ms;
    const dt = lastMs < 0 ? 0 : Math.min(0.1, (ms - lastMs) / 1000);
    lastMs = ms;
    const t = (ms - since) / 1000;
    let target: Pose;
    if (!here || gone) {
      target = pose;
    } else if (walking) {
      const from = walking.route[walking.leg]!;
      const to = walking.route[walking.leg + 1]!;
      const dist = from.distanceTo(to);
      walking.t += (dt * WALK_SPEED) / Math.max(0.01, dist);
      if (walking.t >= 1) {
        walking.leg += 1;
        walking.t = 0;
      }
      if (walking.leg >= walking.route.length - 1) {
        // Arrived.
        const out = walking.leaving;
        walking = null;
        since = ms;
        if (out !== undefined) {
          // Out of the room: whoever draws it takes him to the next one.
          gone = true;
          josh.visible = false;
          target = REST;
          opts.onLeave?.(out);
        } else {
          pos.copy(STATIONS[act.station].at);
          showProps(act.key);
          opts.onActivity?.(act.label);
          target = poseFor(act.key, 0);
        }
      } else {
        const a = walking.route[walking.leg]!;
        const b = walking.route[walking.leg + 1]!;
        const u = walking.t;
        pos.lerpVectors(a, b, u);
        const heading = Math.atan2(b.x - a.x, b.y - a.y);
        const from = STATIONS[walking.from.station];
        const to = STATIONS[act.station];
        if (walking.hopOff && walking.leg === 0) {
          // Off the seat. At a desk the chair rolls back first, him on it; then one hop clear.
          const scoot = from.pull ? 0.45 : 0;
          if (u < scoot) {
            const k = smooth(u / scoot);
            pos.set(a.x + from.pull!.by.x * k, a.y + from.pull!.by.y * k);
            slideSeat(walking.from.station, k);
            lift = from.lift;
            target = poseFor(walking.from.key, 0);
          } else {
            const v = (u - scoot) / (1 - scoot);
            if (from.pull) pos.set(a.x + from.pull.by.x + (b.x - a.x - from.pull.by.x) * v, a.y + from.pull.by.y + (b.y - a.y - from.pull.by.y) * v);
            lift = from.lift * (1 - v) + (from.hop ?? 0) * Math.sin(Math.PI * v);
            if (v > 0.4) turnToward(Math.atan2(b.x - pos.x, b.y - pos.y) || heading, Math.min(1, dt * 10));
            target = v < 0.7 ? poseFor(walking.from.key, 0) : REST;
          }
        } else if (walking.hopOn && walking.leg === walking.route.length - 2) {
          // Onto the seat: he turns to face the way he'll sit and lands in the pose; at a desk he then rolls in.
          const scoot = to.pull ? 0.45 : 0;
          const hopEnd = 1 - scoot;
          if (u < hopEnd) {
            const v = u / hopEnd;
            if (to.pull) pos.set(a.x + (b.x + to.pull.by.x - a.x) * v, a.y + (b.y + to.pull.by.y - a.y) * v);
            lift = to.lift * v + (to.hop ?? 0) * Math.sin(Math.PI * v);
            turnToward(v < 0.25 ? heading : to.yaw, Math.min(1, dt * 10));
            target = v > 0.2 ? poseFor(act.key, 0) : REST;
          } else {
            const k = 1 - smooth((u - hopEnd) / scoot);
            pos.set(b.x + to.pull!.by.x * k, b.y + to.pull!.by.y * k);
            slideSeat(act.station, k);
            lift = to.lift;
            turnToward(to.yaw, 1);
            target = poseFor(act.key, 0);
          }
        } else {
          turnToward(heading, Math.min(1, dt * 10));
          const ya = walking.ys[walking.leg]!;
          const yb = walking.ys[walking.leg + 1]!;
          const climbing = ya !== 0 || yb !== 0;
          if (climbing) lift = ya + (yb - ya) * u + 0.07;
          else lift += (0 - lift) * Math.min(1, dt * 8);
          target = walkPose(t * 9);
          // Short steps on the stairs, so his toes clear the next tread.
          if (climbing) target.legL = target.legR = 0.3 * Math.sin(t * 9);
          if (climbing) target.legR *= -1;
        }
      }
    } else if (ON_TRACK.has(act.key)) {
      // Round the park path, anticlockwise seen from above.
      const speed = act.key === "jogging" ? 1.7 : 1.0;
      lap += (dt * speed) / TRACK.r;
      pos.set(TRACK.x + Math.cos(lap) * TRACK.r, TRACK.z - Math.sin(lap) * TRACK.r);
      facing = Math.atan2(-Math.sin(lap), -Math.cos(lap));
      lift = 0.04; // the path stands a little proud of the grass
      target = poseFor(act.key, t);
      if (dog && act.key === "walking_arlo") {
        // Arlo trots ahead of him on the same path, turned along it.
        const a = lap + 0.78;
        dog.position.set(TRACK.x + Math.cos(a) * TRACK.r, 0.05 + Math.abs(Math.sin(t * 9)) * 0.05, TRACK.z - Math.sin(a) * TRACK.r);
        dog.rotation.y = Math.atan2(-Math.sin(a), -Math.cos(a));
      }
    } else {
      const st = STATIONS[act.station];
      turnToward(st.yaw, Math.min(1, dt * 6));
      lift += (st.lift - lift) * Math.min(1, dt * 6);
      target = poseFor(act.key, t);
      // At a desk he has his back to you: to look for you he rolls out and turns the chair round.
      const swivel = seats.get(act.station);
      const round = swivel && SWIVELS.has(act.station) ? lookRound(ms) : null;
      if (swivel && round) {
        const turn = SWIVEL * round.turn;
        const x = swivel.home.x + swivel.by.x * round.roll;
        const z = swivel.home.z + swivel.by.y * round.roll;
        const [dx, dz] = [st.at.x - swivel.home.x, st.at.y - swivel.home.z];
        slideSeat(act.station, round.roll);
        swivel.node.rotation.y = swivel.turn - turn;
        pos.set(x + dx * Math.cos(turn) - dz * Math.sin(turn), z + dx * Math.sin(turn) + dz * Math.cos(turn));
        facing = st.yaw - turn;
        // Hands off the keys and into his lap.
        target = lerpPose(target, { ...target, armLx: -0.62, armRx: -0.62, armLz: 0.12, armRz: -0.12, head: 0.05, turn: 0 }, round.roll);
      }
      // Moving on: to the thing you tapped, back from it, or to the next step of his day.
      let next: Activity | null = null;
      if (round && round.roll > 0) {
        // Back at the desk first.
      } else if (visit) {
        next = visit;
        visit = null;
        visiting = true;
      } else if (visiting && t > act.seconds) {
        next = cycle[index]!;
        visiting = false;
      } else if (!visiting && cycle.length > 1 && t > act.seconds) {
        index = (index + 1) % cycle.length;
        next = cycle[index]!;
      }
      if (next) {
        const prev = act;
        const toScene = STATION_SCENE[next.station];
        const leaving = toScene !== opts.scene;
        const spot = hub ?? new THREE.Vector2();
        const route = leaving ? routeOut(prev.station, opts.scene, toScene, spot) : routeBetween(prev.station, next.station, spot);
        // On his way out he keeps the station he left, so nothing here moves for a seat in another room.
        act = leaving ? { ...next, station: prev.station } : next;
        since = ms;
        if (route.pts.length > 1 && (leaving || prev.station !== next.station)) {
          walking = {
            route: route.pts,
            ys: route.ys,
            leg: 0,
            t: 0,
            from: prev,
            hopOff: hops(prev.station),
            hopOn: !leaving && hops(next.station),
            leaving: leaving ? index : undefined,
          };
          showProps(null);
          opts.onActivity?.(null);
        } else {
          showProps(next.key);
          opts.onActivity?.(next.label);
        }
      }
    }
    pose = lerpPose(pose, target, dt === 0 ? 1 : Math.min(1, dt * (walking || ON_TRACK.has(act.key) ? 14 : 7)));
    // On the road: the street slides past and wraps, shrinking in and out at the edges.
    if (street) {
      const drift = (ms / 1000) * 2.6;
      street.children.forEach((child, i) => {
        const x = ((((streetHome[i] ?? 0) - drift + 5) % 10) + 10) % 10 - 5;
        child.position.x = x;
        const edge = Math.min(1, (5 - Math.abs(x)) / 0.9);
        child.scale.setScalar(Math.max(0.001, edge) * (streetScale[i] ?? 1));
      });
      for (const wheel of wheels) wheel.rotation.z = -(ms / 1000) * 5.2;
      if (car) car.position.y = 0.025 * Math.abs(Math.sin((ms / 1000) * 6));
    }
  };

  const apply = (ms: number) => {
    const lying = pose.lie;
    josh.position.set(pos.x, 0.02 + lift + pose.bob + (car ? car.position.y : 0), pos.y);
    josh.rotation.y = facing;
    josh.rotation.x = -LIE_ANGLE * lying;
    // Under the covers from the chest down: head, neck, shoulders and arms show once he's lying down.
    const hide = lying > 0.5 && duvet.visible;
    if (hide !== bodyHidden) {
      bodyHidden = hide;
      for (const mesh of joshCovered) mesh.visible = !hide;
    }
    for (const [node, z] of joshHeadParts) node.position.z = z + SLEEP_DROP.josh * lying;
    armL.rotation.set(pose.armLx, 0, pose.armLz);
    armR.rotation.set(pose.armRx, 0, pose.armRz);
    legL.rotation.x = pose.legL;
    legR.rotation.x = pose.legR;
    headNode.rotation.x = headBase + pose.head;
    headNode.rotation.y = pose.turn;
    // Doing it without you: now and then he stops, looks round for you and sighs.
    const alone = here && !gone && !walking && pose.lie < 0.5 ? (opts.alone ?? 0) : 0;
    let sigh = 0;
    let missing = 0;
    if (alone > 0) {
      const look = lookRound(ms)!;
      missing = look.at;
      // Round to the camera, as far as a neck goes.
      let to = Math.PI / 4 + seen().yaw - facing;
      while (to > Math.PI) to -= Math.PI * 2;
      while (to < -Math.PI) to += Math.PI * 2;
      const turn = Math.max(-1.1, Math.min(1.1, to));
      headNode.rotation.y = pose.turn * (1 - missing) + turn * missing;
      // Head hangs: always a little, more while he looks at you.
      headNode.rotation.x = headBase + pose.head * (1 - missing * 0.8) + (alone === 2 ? 0.1 : 0.03) + 0.1 * missing;
      sigh = missing * Math.max(0, Math.sin(look.k * Math.PI * 2 - 0.6));
    }
    bubble.frame(alone === 2 ? 0.75 + 0.25 * missing : missing, josh.position, ms);
    // Eyes drop to the page.
    const down = !walking && missing < 0.3 && pose.lie < 0.5 && props.reading?.visible ? 1 : 0;
    gaze += (down - gaze) * 0.2;
    for (const [node, y] of eyes) node.position.y = y - 0.075 * gaze;
    // A tap: he waves, Ana looks up, Arlo hops.
    if (ms < waveUntil && pose.lie < 0.5) {
      const k = Math.min(1, (waveUntil - ms) / 250);
      armR.rotation.set(pose.armRx + (-0.35 - pose.armRx) * k, 0, pose.armRz + (1.9 + 0.3 * Math.sin(ms / 110) - pose.armRz) * k);
      headNode.rotation.x = headBase + pose.head * (1 - k) - 0.05 * k;
    }
    if (anaHead && anaAt === "reading") anaHead.rotation.y = ms < anaUntil ? -0.5 * Math.min(1, (anaUntil - ms) / 250) : 0;
    if (petNode) petNode.position.y = petBase + (ms < petUntil ? 0.14 * Math.abs(Math.sin((petUntil - ms) / 130)) : 0);
    const waving = ms < waveUntil;
    holdProp(waving ? undefined : props.reading, armL, armR, HOLD.book);
    holdTool(tools[act.key as keyof typeof tools], armR, act.key);
    // Breathing when he's still.
    const still = walking ? 0 : 1;
    josh.scale.y = 1 + 0.012 * still * Math.sin((ms / 1000) * 1.7) - 0.028 * sigh;
    if (ana) {
      const base = ana.userData.baseScaleY ?? (ana.userData.baseScaleY = ana.scale.y);
      ana.scale.y = base * (1 + 0.012 * Math.sin((ms / 1000) * 1.5 + 1.3));
      if (anaHead && anaAt === "reading") anaHead.rotation.x = anaHeadBase + 0.28 + 0.03 * Math.sin((ms / 1000) * 0.4);
    }
    life(ms);
  };

  // Rearranging: the movable pieces stand where the saved
  // arrangement puts them; in Decorate mode a tap picks one and rings show
  // the spots it fits (src/lib/mini-me-scenes.ts decides, so nothing can be
  // put inside anything or in his way).
  let layout: Layout = { ...(opts.layout ?? {}) };
  const decorNodes = new Map<string, Array<{ node: THREE.Object3D; home: THREE.Vector3 }>>();
  for (const item of DECOR_ITEMS) {
    if (item.scene !== opts.scene) continue;
    const nodes = [item.name, ...(item.twins ?? [])]
      .map((name) => room.getObjectByName(name))
      .filter((n): n is THREE.Object3D => Boolean(n))
      .map((node) => ({ node, home: node.position.clone() }));
    if (nodes.length > 0) decorNodes.set(item.name, nodes);
  }
  const movable = () => DECOR_ITEMS.filter((item) => decorNodes.get(item.name)?.some(({ node }) => node.visible));
  let clutterOff: THREE.Object3D[] = [];
  const applyLayout = () => {
    for (const [name, nodes] of decorNodes) {
      const [dx, dz] = decorOffset(name, layout);
      for (const { node, home } of nodes) node.position.set(home.x + dx, home.y, home.z + dz);
      if (name === "unlock_lamp" && lampLight) lampLight.position.set(LAMP.x + dx, LAMP.y, LAMP.z + dz);
    }
    // The day's clutter gives way to furniture standing on its spot.
    for (const node of clutterOff) node.visible = true;
    clutterOff = [];
    for (const path of clutterHidden(layout, opts.scene)) {
      const [group, part] = path.split("/");
      const parent = group ? room.getObjectByName(group) : undefined;
      const node = parent?.children.find((c, i) => (c.name || String(i)) === part);
      if (node) {
        node.visible = false;
        clutterOff.push(node);
      }
    }
  };
  applyLayout();
  const rings = new THREE.Group();
  pivot.add(rings);
  const ringShape = new THREE.RingGeometry(0.46, 0.62, 40);
  const ringTouch = new THREE.CircleGeometry(0.95, 24);
  const ringLook = new THREE.MeshBasicMaterial({ color: "#3b3428", transparent: true, opacity: 0.9, depthTest: false });
  const ringHere = new THREE.MeshBasicMaterial({ color: "#E8644A", transparent: true, opacity: 0.9, depthTest: false });
  const ringClear = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  let decorating = false;
  let picked: string | null = null;
  const showRings = () => {
    rings.clear();
    if (!decorating || !picked) return;
    const flat = (mesh: THREE.Mesh, at: Spot, y: number) => {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(at[0], y, at[1]);
      mesh.renderOrder = 5;
      return mesh;
    };
    rings.add(flat(new THREE.Mesh(ringShape, ringHere), layout[picked] ?? decorHome(picked), 0.09));
    for (const spot of decorChoices(layout, picked)) {
      const ring = new THREE.Group();
      ring.userData.spot = spot.at;
      ring.add(flat(new THREE.Mesh(ringShape, ringLook), spot.at, 0.09), flat(new THREE.Mesh(ringTouch, ringClear), spot.at, 0.1));
      rings.add(ring);
    }
  };

  // Something just opened: the camera goes over and each piece pops up out of
  // the floor with a burst of paper bits, then he has the room again.
  const popping = (opts.motion ? (opts.reveal ?? []) : [])
    .map((name) => room.getObjectByName(name))
    .filter((n): n is THREE.Object3D => n !== undefined && n.visible)
    .map((node) => ({ node, home: node.scale.clone() }));
  party = popping.length > 0 ? new Party(pivot) : null;
  let popAt = -1;
  if (party) {
    room.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const { node } of popping) box.expandByObject(node);
    party.centre.copy(box.getCenter(new THREE.Vector3()));
    party.top = box.max.y;
  }
  const POP_MS = 700;
  const pop = (ms: number) => {
    if (!party) return;
    if (popAt < 0) popAt = ms + 500;
    const t = (ms - popAt) / POP_MS;
    const c = Math.max(0, Math.min(1, t));
    // Up past full size and back: a bounce, never below nothing.
    const k = t <= 0 ? 0.001 : t >= 1 ? 1 : Math.max(0.001, 1 + 2.4 * (c - 1) ** 3 + 1.4 * (c - 1) ** 2);
    for (const { node, home } of popping) node.scale.copy(home).multiplyScalar(k);
    party.frame((ms - popAt) / 1000);
    party.look = ms - popAt < 3600;
  };
  // A present waiting to be opened gives a little hop now and then.
  const gift = atHome && shown.has("gift_box") ? room.getObjectByName("gift_box") : undefined;
  const giftLid = gift?.getObjectByName("gift_lid");
  const giftHome = gift ? { y: gift.position.y, lid: giftLid?.position.y ?? 0 } : null;
  const wiggle = (ms: number) => {
    if (!gift || !giftHome) return;
    const t = (ms / 1000) % 3.2;
    const hop = t < 0.9 ? Math.abs(Math.sin((t / 0.9) * Math.PI * 2)) * (1 - t / 0.9) : 0;
    gift.position.y = giftHome.y + 0.24 * hop;
    gift.rotation.z = 0.07 * hop * Math.sin(ms / 60);
    if (giftLid) giftLid.position.y = giftHome.lid + 0.1 * hop;
  };

  // The rest of the home stands round the room. On the first look it comes in once this room is up; after
  // that it's in memory, so it's there from the start.
  let disposed = false;
  const settle = async () => {
    const all = opts.homePieces ?? opts.pieces;
    const parts = homeRoom ? (["hall", ...around] as const) : [];
    const groups = parts.map((part) => {
      const pieces = all.filter((name) => name !== "gift_box" || opts.present === part);
      return loadNeighbour(part, { pieces, light, layout: opts.layout ?? {}, ana: anaAt, glass: part === glass });
    });
    for (const [i, part] of parts.entries()) {
      const group = await groups[i]!;
      if (disposed) return;
      group.position.copy(away(part));
      if (shownOnce) await picture.prepare(group, camera, scene);
      if (disposed) return;
      if (part !== "hall") foldRoom(part, group);
      foldWalls(part, wallsOf(part).flatMap((wall, i) => (group.getObjectByName(`shell_${i}`) ? [{ wall, node: group.getObjectByName(`shell_${i}`)! }] : [])));
      fold(1);
      pivot.add(group);
      shadowsAt = -1;
      if (shownOnce && !opts.motion) {
        picture.setMirror(side < 0);
        picture.render(scene, camera);
      }
    }
  };
  let shownOnce = false;
  const settled = settle().catch((error) => console.error("[mini-me] the rooms round this one failed", error));
  if (whole || carried) await settled;
  await picture.prepare(scene, camera);

  let camMs = -1;
  place();
  return {
    snap: (swing = false) => {
      const to = goal();
      rig.view = swing ? { ...to, yaw: to.yaw - 0.3 * side } : to;
      folded = fold(1);
      place();
    },
    gliding: () => !folded || (!rig.free && !(rig.view && arrived(rig.view, goal()))),
    headFor: (to) => {
      if (homeRoom) heading = to;
    },
    under: (x, y) => {
      const view = seen();
      const from = eye(view);
      const way = ray(view, x * side, y, shape());
      const floor = homeRoom ? floorAt(from, way, glass) : null;
      let far = floor?.far ?? (homeRoom ? null : hitBox(from, way, [-5.2, -0.4, -5.2], [5.2, 0, 5.2]));
      let into = floor?.room ?? null;
      for (const { node, min, max } of boxesNow()) {
        if (!node.visible) continue;
        const hit = hitBox(from, way, min, max);
        if (hit === null || (far !== null && hit >= far)) continue;
        far = hit;
        into = homeRoom;
      }
      // Off the place altogether: the middle of it, so zooming there never ends up in empty air.
      if (far === null) {
        const home = homeRoom ? homeMiddle : LOOK_AT;
        return { at: [home.x + planFrom[0], home.y + planFrom[1], home.z + planFrom[2]], room: null };
      }
      return { at: [from[0] + way[0] * far, from[1] + way[1] * far, from[2] + way[2] * far], room: into };
    },
    reach: () => ({ room: roomDistance(), home: homeDistance(), farthest: homeRoom ? homeDistance() * 1.3 : roomDistance() * 1.6, bounds: homeRoom ? HOME_BOUNDS : PLACE_BOUNDS }),
    side,
    tap: (x, y, ms) => {
      camera.updateMatrixWorld();
      pivot.updateMatrixWorld(true);
      raycaster.setFromCamera(tapAt.set(x * side, y), camera);
      const hit = raycaster.intersectObject(pivot, true).find((h) => {
        for (let n: THREE.Object3D | null = h.object; n; n = n.parent) if (!n.visible) return false;
        return true;
      });
      if (!hit) return null;
      const asleep = act.key === "sleeping" || cycle[index]!.key === "sleeping";
      for (let n: THREE.Object3D | null = hit.object; n; n = n.parent) {
        const next = HOME_ROOMS.find((r) => n!.name === `home_${r}`) ?? (ana && n === ana && !inBedroom ? "bedroom" : null);
        if (next) return { message: "", room: next };
        if (n.name === "home_hall") return null;
      }
      // From further off a tap only goes in.
      if (whole) return { message: "", room: homeRoom! };
      const leads = homeRoom ? LEADS_TO[homeRoom] : undefined;
      for (let n: THREE.Object3D | null = hit.object; n; n = n.parent) {
        if (leads?.[n.name]) return { message: "", room: leads[n.name] };
        if (n === josh) {
          if (asleep) return { message: "Shh. He's asleep." };
          waveUntil = ms + 1600;
          return { message: "He waves at you." };
        }
        if (ana && n === ana) {
          if (anaAt === "sleeping") return { message: "Ana is asleep." };
          anaUntil = ms + 1500;
          return { message: "Ana looks up from her book." };
        }
        if (n.name === "gift_box") return { message: "", present: true };
        if (n.name === "window") return { message: "", peek: true };
        const go = SCENES[opts.scene].taps[n.name];
        if (go) {
          if (go.station === "arlo" || n.name === "park_arlo") {
            petNode = n;
            if (ms > petUntil) petBase = n.position.y;
            petUntil = ms + 900;
          }
          if (asleep) return { message: "He's asleep. Try again in the morning." };
          if (!opts.motion) return { message: "That's where he does this: " + go.label.toLowerCase() + "." };
          if (ON_TRACK.has(act.key) || act.key === "driving") return null;
          // He's in another room: he comes over for it.
          if (!here || gone) return { message: "He's coming.", call: { key: go.key, station: go.station, label: go.label, seconds: VISIT_SECONDS } };
          if (!walking && !visit && act.station === go.station) return { message: "He's already there." };
          visit = { key: go.key, station: go.station, label: go.label, seconds: VISIT_SECONDS };
          return { message: go.station === "arlo" ? "Arlo perks up. He's coming over." : "On his way over." };
        }
        const note = TAP_NOTES[n.name];
        if (note) {
          if (n.name === "park_arlo") {
            petNode = n;
            if (ms > petUntil) petBase = n.position.y;
            petUntil = ms + 900;
          }
          return { message: note };
        }
      }
      return null;
    },
    canDecorate: movable().length > 0,
    setDecorate: (on) => {
      decorating = on;
      picked = null;
      showRings();
    },
    decorTap: (x, y) => {
      camera.updateMatrixWorld();
      pivot.updateMatrixWorld(true);
      raycaster.setFromCamera(tapAt.set(x * side, y), camera);
      const names = movable().map((i) => i.label.toLowerCase());
      const ask = `Tap the ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0]}.`;
      if (picked) {
        const ring = raycaster.intersectObject(rings, true)[0]?.object.parent;
        const spot = ring?.userData.spot as Spot | undefined;
        if (spot) {
          layout = moveDecor(layout, picked, spot);
          picked = null;
          applyLayout();
          showRings();
          return { message: "Moved.", layout: { ...layout } };
        }
      }
      const hit = raycaster.intersectObject(room, true).find((h) => {
        for (let n: THREE.Object3D | null = h.object; n; n = n.parent) if (!n.visible) return false;
        return true;
      });
      let item: (typeof DECOR_ITEMS)[number] | undefined;
      for (let n: THREE.Object3D | null = hit?.object ?? null; n && !item; n = n.parent) {
        const name = n.name;
        item = movable().find((i) => i.name === name || i.twins?.includes(name));
      }
      picked = item && item.name !== picked ? item.name : null;
      showRings();
      if (!item) return { message: ask };
      if (!picked) return { message: ask };
      const spots = decorChoices(layout, picked).length;
      if (spots === 0) {
        picked = null;
        showRings();
        return { message: `Nowhere else fits the ${item.label.toLowerCase()} right now.` };
      }
      return { message: `Tap a ring to move the ${item.label.toLowerCase()}.` };
    },
    snapshot: () => {
      picture.setMirror(side < 0);
      picture.render(scene, camera);
      // The canvas is see-through; a JPEG isn't, so put the sky behind it.
      const photo = document.createElement("canvas");
      photo.width = canvas.width;
      photo.height = canvas.height;
      const ink = photo.getContext("2d");
      if (!ink) return canvas.toDataURL("image/jpeg", 0.92);
      const sky = ink.createLinearGradient(0, 0, 0, photo.height);
      sky.addColorStop(0, light.backdrop[0]);
      sky.addColorStop(1, light.backdrop[1]);
      ink.fillStyle = sky;
      ink.fillRect(0, 0, photo.width, photo.height);
      if (picture.turnedByPage) {
        ink.translate(photo.width, 0);
        ink.scale(-1, 1);
      }
      ink.drawImage(canvas, 0, 0);
      return photo.toDataURL("image/jpeg", 0.92);
    },
    names: () =>
      HOME_ROOMS.map((room) => {
        const [nx, nz] = NAME_SPOT[room];
        const at = away(room).add(new THREE.Vector3(nx, 0, nz)).project(camera);
        return { room, x: (at.x * side + 1) / 2, y: (1 - at.y) / 2 };
      }),
    resize: (nw, nh) => {
      if (nw === w && nh === h) return;
      w = nw;
      h = nh;
      renderer.setSize(nw, nh, false);
      picture.resize();
      place();
    },
    sharpness: (scale) => picture.setScale(scale),
    frame: (ms) => {
      shownOnce = true;
      // Set as each frame is drawn: the room before may still be on screen while this one is made.
      picture.setMirror(side < 0);
      if (opts.motion) step(ms);
      apply(opts.motion ? ms : 0);
      if (opts.motion) {
        pop(ms);
        wiggle(ms);
      }
      const dt = camMs < 0 ? 0 : Math.max(0, Math.min(0.1, (ms - camMs) / 1000));
      camMs = ms;
      if (!rig.view) rig.view = goal();
      else if (!rig.free) rig.view = between(rig.view, goal(), opts.motion ? 1 - Math.exp(-dt * GLIDE) : 1);
      folded = fold(opts.motion ? 1 - Math.exp(-dt * FOLD) : 1);
      place();
      if (!opts.motion || shadowsAt < 0 || ms - shadowsAt >= SHADOWS_EVERY) {
        shadowsAt = ms;
        renderer.shadowMap.needsUpdate = true;
      }
      picture.render(scene, camera);
    },
    dispose: (keep = false) => {
      disposed = true;
      const paints = new Set<THREE.Material>();
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if ((node as THREE.Light).isLight) (node as THREE.DirectionalLight).shadow?.dispose();
        if (!mesh.geometry || mesh.geometry.userData.kept === "home") return;
        if (!mesh.geometry.userData.kept) mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) paints.add(material);
      });
      hold(`${opts.scene}${whole ? " home" : ""}`, [...paints]);
      wip?.dispose();
      bubble.dispose();
      for (const thing of [ringShape, ringTouch, ringLook, ringHere, ringClear]) thing.dispose();
      underTexture.dispose();
      if (!keep) leaveHome(canvas);
    },
  };
}
