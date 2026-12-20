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
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SWITCHABLE_PIECES, type RoomLight } from "@/lib/mini-me-look";
import type { Activity, ActivityKey, AnaActivity, FitKey, SceneKey, StationKey } from "@/lib/mini-me-routine";

export type LiveRoomOptions = {
  /** The place: his room, the office, his car or the park (one GLB each). */
  sceneUrl: string;
  scene: SceneKey;
  /** What he's wearing: colours swapped on his clothes. */
  outfit: FitKey;
  joshUrl: string;
  pieces: string[];
  light: RoomLight;
  /** Animate him; off when the person asks for reduced motion (he stays at the first station). */
  motion: boolean;
  /** What he does, in order; he walks from one to the next and loops. */
  cycle: Activity[];
  /** Ana, at home in his room: her model and what she's doing (reading on her side of the bed, or asleep). */
  anaUrl?: string | null;
  ana?: AnaActivity | null;
  /** Told what he's doing now ("Working at his desk"), or null while he walks. */
  onActivity?: (label: string | null) => void;
};

/** A set camera angle: his own places in the room, or straight down. */
export type ViewKey = "desk" | "bed" | "workshop" | "top";

/** What a tap landed on: words to show, and whether it asks to flip day and night. */
export type TapResult = { message: string; peek?: boolean } | null;

export type LiveRoomHandle = {
  setYaw: (radians: number) => void;
  /** Close up (the camera follows him) or the whole room. Eases over; snaps when not animating. */
  setClose: (close: boolean, snap?: boolean) => void;
  /** Anywhere between: 0 = the whole room, 1 = close on him, up to ZOOM_MAX nearer still. */
  setZoom: (zoom: number, snap?: boolean) => void;
  getZoom: () => number;
  /** A set angle (null goes back to following him). */
  setView: (view: ViewKey | null, snap?: boolean) => void;
  /** The views this place has. */
  views: ViewKey[];
  /** A tap at x, y in -1..1 (centre 0, up positive): he, Ana and Arlo react, things send him over. */
  tap: (x: number, y: number, ms: number) => TapResult;
  /** Draw now and hand back the picture (a JPEG data URL). */
  snapshot: () => string;
  resize: (width: number, height: number) => void;
  /** Move him on to `ms` and draw one frame. */
  frame: (ms: number) => void;
  dispose: () => void;
};

// Blender's Z-up room in three's Y-up: (x, y, z) -> (x, z, -y). He faces
// +Z when yaw is 0.
const LAMP = new THREE.Vector3(4.4, 3.15, -4.0);
const FAIRY = new THREE.Vector3(0, 5.0, -4.0);
const BENCH = new THREE.Vector3(2.6, 2.2, -3.4);
const MONITOR = new THREE.Vector3(-1.4, 2.0, -3.3);
const PRINTER = new THREE.Vector3(0.72, 1.6, -3.5);
const LOOK_AT = new THREE.Vector3(0.2, 1.9, 0);
/** The open floor each walk passes through, per place. */
const HUBS: Record<string, THREE.Vector2> = {
  room: new THREE.Vector2(1.1, -0.9),
  office: new THREE.Vector2(0.4, 0.2),
};

type Station = {
  /** Where he stands or sits (x, z) and which way he faces. */
  at: THREE.Vector2;
  yaw: number;
  /** A floor point he walks to first (in front of furniture). */
  exit: THREE.Vector2;
  /** Lift when sitting (bean bag, bed edge) or lying. */
  lift: number;
  /** He hops on and off seats instead of sliding through them: how high the hop goes. */
  hop?: number;
  /** A chair at a desk or table: it slides back with him (x, z) so his legs come out from under before he gets up. */
  pull?: { node: string; by: THREE.Vector2 };
};

const STATIONS: Record<StationKey, Station> = {
  // Square to the desk: he sits at the front of the chair with his legs under the desk.
  desk: { at: new THREE.Vector2(-1.4, -2.84), yaw: Math.PI, exit: new THREE.Vector2(0.0, -1.75), lift: 0.06, hop: 0.75, pull: { node: "chair", by: new THREE.Vector2(0, 1.0) } },
  printer: { at: new THREE.Vector2(0.72, -2.55), yaw: Math.PI, exit: new THREE.Vector2(0.72, -1.9), lift: 0 },
  bench: { at: new THREE.Vector2(2.6, -2.48), yaw: Math.PI, exit: new THREE.Vector2(2.2, -1.75), lift: 0 },
  beanbag: { at: new THREE.Vector2(3.55, -0.1), yaw: -Math.PI * 0.2, exit: new THREE.Vector2(1.15, -0.85), lift: 0.42, hop: 1.2 },
  arlo: { at: new THREE.Vector2(1.02, 0.7), yaw: 0.877, exit: new THREE.Vector2(1.02, 0.7), lift: -0.43 },
  // The bed's head is on the left wall: his side is the one nearer the
  // front of the room, Ana's is nearer the back wall. `at` is where his feet lie.
  bed: { at: new THREE.Vector2(-0.52, 3.35), yaw: Math.PI / 2, exit: new THREE.Vector2(0.9, 3.1), lift: 2.68, hop: 0.5 },
  // Sitting on the foot of the bed, legs over the edge.
  bedside: { at: new THREE.Vector2(-0.42, 3.3), yaw: Math.PI / 2, exit: new THREE.Vector2(0.9, 3.1), lift: 0.745, hop: 0.45 },
  center: { at: new THREE.Vector2(1.1, 0.3), yaw: Math.PI / 4, exit: new THREE.Vector2(1.1, 0.3), lift: 0 },
  // Office (public/mini-me/office.glb).
  office_desk: { at: new THREE.Vector2(-1.4, -2.44), yaw: Math.PI, exit: new THREE.Vector2(0.0, -1.5), lift: 0.06, hop: 0.75, pull: { node: "office_chair", by: new THREE.Vector2(0, 1.0) } },
  // Side-on to the board so his marker hand reaches it and his face stays in view.
  whiteboard: { at: new THREE.Vector2(-2.82, 1.0), yaw: 0, exit: new THREE.Vector2(-2.3, 0.5), lift: 0 },
  coffee: { at: new THREE.Vector2(3.7, -2.52), yaw: Math.PI, exit: new THREE.Vector2(3.7, -1.6), lift: 0 },
  meeting: { at: new THREE.Vector2(0.34, 1.9), yaw: Math.PI / 2, exit: new THREE.Vector2(-0.66, 0.45), lift: 0.06, hop: 0.75, pull: { node: "meet_chair", by: new THREE.Vector2(-1.0, 0) } },
  // Car (public/mini-me/car.glb): the car stays put and the street slides by.
  // He sits on the seat, back against the seat back, and rides the car's bounce.
  driver_seat: { at: new THREE.Vector2(-0.33, 0.5), yaw: Math.PI / 2, exit: new THREE.Vector2(-0.33, 0.5), lift: 0.66 },
  // Park (public/mini-me/park.glb): he goes round the path.
  track: { at: new THREE.Vector2(2.9, 0.3), yaw: Math.PI, exit: new THREE.Vector2(3.4, 0.3), lift: 0 },
};

/** The park path: a circle he jogs or walks round (x, z centre and the radius of its centre line). */
const TRACK = { x: 0.3, z: 0.3, r: 2.6 };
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

/** Ana's spots on her side of the bed (x, z), and how high she sits or lies. */
const ANA_SPOT: Record<AnaActivity, { at: THREE.Vector2; yaw: number; lift: number }> = {
  reading: { at: new THREE.Vector2(-1.9, 0.85), yaw: Math.PI / 2, lift: 0.78 },
  sleeping: { at: new THREE.Vector2(-0.6, 0.85), yaw: Math.PI / 2, lift: 2.58 },
};

const WALK_SPEED = 1.7; // room units per second
export const ZOOM_MAX = 1.35;

/** Set camera angles per place: where to look, how near (as zoom), and how far tipped to straight down. */
const VIEWS: Partial<Record<string, Partial<Record<ViewKey, { look: THREE.Vector3; zoom: number; tilt: number }>>>> = {
  room: {
    desk: { look: new THREE.Vector3(-1.1, 1.7, -2.7), zoom: 1.0, tilt: 0 },
    bed: { look: new THREE.Vector3(-2.0, 1.4, 2.1), zoom: 0.85, tilt: 0 },
    workshop: { look: new THREE.Vector3(1.8, 1.6, -2.7), zoom: 0.95, tilt: 0 },
    top: { look: new THREE.Vector3(0, 0, 0), zoom: 0.1, tilt: 1 },
  },
  office: { top: { look: new THREE.Vector3(0, 0, 0), zoom: 0.1, tilt: 1 } },
  car: { top: { look: new THREE.Vector3(0, 0, 0), zoom: 0.1, tilt: 1 } },
  park: { top: { look: new THREE.Vector3(0, 0, 0), zoom: 0.1, tilt: 1 } },
};

/** Things you can tap to send him over: the named node hit, where he goes and what he does there. */
const TAP_STATIONS: Record<string, { station: StationKey; key: ActivityKey; label: string }> = {
  desk: { station: "desk", key: "working", label: "Working at his desk" },
  chair: { station: "desk", key: "working", label: "Working at his desk" },
  station_printer: { station: "printer", key: "printing", label: "Checking on the print" },
  bench: { station: "bench", key: "tinkering", label: "Tinkering at the bench" },
  station_woodshop: { station: "bench", key: "woodworking", label: "Hammering at the bench" },
  birdhouse_wip: { station: "bench", key: "woodworking", label: "Hammering at the bench" },
  shop_bean_bag: { station: "beanbag", key: "reading", label: "Reading in the bean bag" },
  bed_double: { station: "bedside", key: "reading", label: "Reading on the bed" },
  bed_day: { station: "bedside", key: "reading", label: "Reading on the bed" },
  unlock_bed: { station: "bedside", key: "reading", label: "Reading on the bed" },
  unlock_arlo_happy: { station: "arlo", key: "arlo", label: "Petting Arlo" },
  unlock_arlo_low: { station: "arlo", key: "arlo", label: "Petting Arlo" },
  office_desk: { station: "office_desk", key: "office_work", label: "Working at his desk" },
  office_chair: { station: "office_desk", key: "office_work", label: "Working at his desk" },
  whiteboard: { station: "whiteboard", key: "whiteboard", label: "Drawing on the whiteboard" },
  coffee: { station: "coffee", key: "coffee", label: "Getting a coffee" },
  meeting: { station: "meeting", key: "meeting", label: "Sitting at the meeting table" },
  meet_chair: { station: "meeting", key: "meeting", label: "Sitting at the meeting table" },
};

/** Things that only say what they are. */
const TAP_NOTES: Record<string, string> = {
  window: "",
  shop_telescope: "His telescope, bought with parts.",
  shop_drone_shelf: "Drones he built during focus timers.",
  shop_fairy_lights: "Fairy lights, bought with parts.",
  maker_shelf: "Things he made from tasks and habits you finished.",
  shelf: "His books.",
  big_plant: "His plant. It perks up when the day goes well.",
  focus_drone: "The drone he's building in focus time.",
  unlock_lamp: "His lamp, unlocked by levelling up.",
  unlock_poster: "His poster, unlocked by levelling up.",
  poster_chart: "The chart goes up when money needs a look.",
  unlock_hoodie: "His hoodie, unlocked by levelling up.",
  unlock_shoes: "His shoes, unlocked by levelling up.",
  shoes_dusty: "Dusty shoes: not many steps lately.",
  nightstand: "The nightstand.",
  photo: "A photo of the family.",
  slip_tired: "Coffee cups: a short night.",
  slip_hungry: "Takeout and an empty plate: no meal logged for a while.",
  slip_money: "Envelopes: money is waiting in Needs you.",
  mess_1: "Laundry: a focus habit was missed twice.",
  mess_2: "Mess: phone time is piling up.",
  park_arlo: "Arlo is out on his walk.",
  car: "On the road.",
};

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
    case "sleeping":
      p.lie = 1;
      p.head = 0.3; // chin tucked toward the covers, face to the room
      break;
    case "scrolling": // on the bed edge, head down over the phone
      p.legL = p.legR = -1.1;
      // Phone held up in both hands, screen to his face, thumbs twitching; head bent to it.
      p.armLx = -1.4 + 0.02 * sin(t * 7);
      p.armRx = -1.4 + 0.02 * sin(t * 7 + 1.7);
      p.armLz = 0.42;
      p.armRz = -0.42;
      p.head = 0.4 + 0.03 * sin(t * 2.1);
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

function routeBetween(from: StationKey, to: StationKey, hub: THREE.Vector2): THREE.Vector2[] {
  const a = STATIONS[from];
  const b = STATIONS[to];
  const pts = [a.at, a.exit, hub, b.exit, b.at].map((v) => v.clone());
  // Drop points that repeat (center's exit is itself).
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1] as THREE.Vector2) > 0.05);
}

/**
 * A book or phone really held: it sits between the two hands, just above
 * them, turned so its pages or screen face the holder's eyes (we see its
 * back). `up` / `out` place its centre from the midpoint of the hands.
 */
const HOLD = {
  book: { up: 0.1, out: 0.28, tilt: 0.75 },
  phone: { up: 0.12, out: 0.24, tilt: 0.6 },
};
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

/** Meshes outside the head: hidden while asleep so the covers lie over them, not through them. */
function bodyMeshes(root: THREE.Object3D, head: THREE.Object3D | undefined): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    let p: THREE.Object3D | null = node;
    let prop = false;
    while (p && p !== head) {
      if (p.name.startsWith("prop_")) prop = true;
      p = p.parent;
    }
    // Props keep their own show/hide (showProps); hair stays (it frames the face on the pillow).
    if (!p && !prop && !node.name.startsWith("hair")) out.push(mesh);
  });
  return out;
}

function loadGlb(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => loader.load(url, (gltf) => resolve(gltf.scene), undefined, reject));
}

export async function buildLiveRoom(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  opts: LiveRoomOptions,
): Promise<LiveRoomHandle> {
  const { light } = opts;
  const cycle: Activity[] = opts.cycle.length > 0 ? opts.cycle : [{ key: "waving", station: "center", label: "", seconds: 30 }];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0 - light.dim * 0.25;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = (light.night ? 0.35 : 0.6) * (1 - light.dim * 0.45);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const inRoom = opts.scene === "room";
  const anaAt = inRoom && opts.anaUrl && opts.ana ? opts.ana : null;
  const [room, josh, ana] = await Promise.all([
    loadGlb(loader, opts.sceneUrl),
    loadGlb(loader, opts.joshUrl),
    anaAt && opts.anaUrl ? loadGlb(loader, opts.anaUrl).catch(() => null) : Promise.resolve(null),
  ]);

  const pivot = new THREE.Group();
  scene.add(pivot);
  pivot.add(room);
  josh.rotation.order = "YXZ";
  pivot.add(josh);
  if (ana) {
    ana.rotation.order = "YXZ";
    pivot.add(ana);
  }

  // Show only what the day calls for.
  const shown = new Set(opts.pieces);
  const switchable = new Set<string>(SWITCHABLE_PIECES);
  const named = new Map<string, THREE.Object3D>();
  // Josh first, so his joints win over same-named nodes in the room (Arlo has a "head").
  for (const root of [josh, room, ...(ana ? [ana] : [])]) {
    root.traverse((node) => {
      if (switchable.has(node.name)) node.visible = shown.has(node.name);
      if (node.name === "sun") node.visible = !light.night;
      if (node.name === "moon") node.visible = light.night;
      if (
        root !== ana &&
        /^(arm|leg)_[lr]_pivot$|^prop_|^head$|^sleep_duvet$|^sleep_lump_(josh|ana)$|^bed_day$|^unlock_bed$|^chair$|^office_chair$|^meet_chair$|^park_arlo$|^scroll$|^car$|^wheel_/.test(node.name) &&
        !named.has(node.name)
      )
        named.set(node.name, node);
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (material?.name === "sky") {
          material.color.set(light.sky);
          material.emissive.set(light.sky);
          material.emissiveIntensity = 0.9;
        }
        if (material?.name === "lens" || material?.name === "glass") mesh.castShadow = false;
      }
    });
  }
  // His clothes for the moment.
  const fit = FITS[opts.outfit] ?? {};
  josh.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const colour = material?.name ? fit[material.name] : undefined;
    if (colour) material.color.set(colour);
  });
  const joint = (name: string) => named.get(name) ?? new THREE.Object3D();
  const armL = joint("arm_l_pivot");
  const armR = joint("arm_r_pivot");
  const legL = joint("leg_l_pivot");
  const legR = joint("leg_r_pivot");
  const headNode = joint("head");
  const headBase = headNode.rotation.x;
  const joshBody = bodyMeshes(josh, named.get("head"));
  // His eyes (and their highlights) can drop to what he's holding.
  const eyes: Array<[THREE.Object3D, number]> = [];
  headNode.traverse((node) => {
    if (/^eye/.test(node.name)) eyes.push([node, node.position.y]);
  });
  let gaze = 0;
  let bodyHidden = false;
  const props: Partial<Record<ActivityKey, THREE.Object3D>> = {
    scrolling: joint("prop_phone"),
    reading: joint("prop_book"),
    woodworking: joint("prop_hammer"),
  };
  // The bed: made by day; while someone sleeps the duvet is pulled up, with a mound for each sleeper.
  const duvet = joint("sleep_duvet");
  const lumpJosh = joint("sleep_lump_josh");
  const lumpAna = joint("sleep_lump_ana");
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
    if (anaAt === "sleeping") for (const mesh of bodyMeshes(ana, anaHead)) mesh.visible = false;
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
  const dog = named.get("park_arlo") ?? null;
  const street = named.get("scroll") ?? null;
  const car = named.get("car") ?? null;
  const wheels = [...named.entries()].filter(([k]) => k.startsWith("wheel_")).map(([, v]) => v);
  const streetHome = street ? street.children.map((c) => c.position.x) : [];
  const streetScale = street ? street.children.map((c) => c.scale.x) : [];

  // Light: warm sun by day, cool moonlight at night, both dimmer as he tires.
  const warm = new THREE.Color(light.night ? "#9FA8D8" : "#FFE7C2");
  const hemi = new THREE.HemisphereLight(
    light.night ? "#8C93C4" : "#FFF4E2",
    light.night ? "#3E3A4C" : "#C9A27A",
    (light.night ? 0.55 : 1.0) * (1 - light.dim * 0.4),
  );
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(warm, (light.night ? 0.9 : 2.3) * (1 - light.dim * 0.45));
  sun.position.set(9, 14, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun);
  // Window light falling in.
  const windowLight = new THREE.PointLight(light.night ? "#7F8CD0" : "#CFE9FF", light.night ? 2 : 6, 9, 1.6);
  windowLight.position.set(-1.3, 3.6, -3.6);
  scene.add(windowLight);
  if (inRoom && shown.has("unlock_lamp")) {
    const lamp = new THREE.PointLight("#FFC978", light.night || light.dim > 0.5 ? 14 : 4, 10, 1.6);
    lamp.position.copy(LAMP);
    scene.add(lamp);
  }
  if (inRoom && shown.has("shop_fairy_lights")) {
    const fairy = new THREE.PointLight("#FFD889", light.night ? 10 : 3, 9, 1.8);
    fairy.position.copy(FAIRY);
    scene.add(fairy);
  }
  if (inRoom && (shown.has("focus_drone") || shown.has("station_woodshop"))) {
    const desk = new THREE.PointLight("#FFE1A0", 5, 5, 1.6);
    desk.position.copy(BENCH);
    scene.add(desk);
  }
  if (inRoom || opts.scene === "office") {
    const monitor = new THREE.PointLight("#9CD3FF", light.night ? 5 : 2, 4, 1.6);
    monitor.position.copy(opts.scene === "office" ? new THREE.Vector3(-1.4, 2.0, -3.5) : MONITOR);
    scene.add(monitor);
  }
  if (!inRoom) windowLight.visible = opts.scene === "office";
  if (inRoom && shown.has("station_printer")) {
    const printer = new THREE.PointLight("#FF9A4D", 3, 2.5, 1.6);
    printer.position.copy(PRINTER);
    scene.add(printer);
  }
  const phoneGlow = new THREE.PointLight("#8FC8FF", 0, 3.5, 1.5);
  scene.add(phoneGlow);

  const camera = new THREE.PerspectiveCamera(26, width / height, 0.5, 120);
  let yaw = 0;
  let w = width;
  let h = height;
  // Close up, the camera follows him so his face reads on a phone; the
  // whole room backs off to show everything. Both ease (see follow()).
  // Zoom runs from the whole room (0) through close on him (1) to nearer still.
  let zoom = 1;
  let view: ViewKey | null = null;
  let tilt = 0; // 0 = the usual angle, 1 = straight down
  const views = { ...(VIEWS[opts.scene] ?? {}) };
  // No workshop corner to look at until a station is built.
  if (!opts.pieces.some((p) => p.startsWith("station_"))) delete views.workshop;
  const look = LOOK_AT.clone();
  let dist = 0;
  const lookGoal = new THREE.Vector3();
  const himGoal = new THREE.Vector3();
  const fullDistance = () => 27 * Math.max(1, 1.36 / Math.max(0.6, w / h));
  const closeDistance = () => 16 * Math.max(1, 1.1 / Math.max(0.6, w / h));
  const goalDistance = () => {
    const z = view ? (views[view]?.zoom ?? 0) : zoom;
    return fullDistance() + (closeDistance() - fullDistance()) * z;
  };
  const goalLook = () => {
    const set = view ? views[view] : undefined;
    if (set) return lookGoal.copy(set.tilt > 0.5 ? LOOK_AT : set.look);
    // Stay inside the room so the frame never swings out past a wall.
    const x = Math.max(-2.6, Math.min(2.6, josh.position.x));
    const z = Math.max(-2.8, Math.min(2.6, josh.position.z));
    himGoal.set(x, 1.75 + josh.position.y * 0.7, z);
    return lookGoal.copy(LOOK_AT).lerp(himGoal, Math.max(0, Math.min(1, zoom)));
  };
  const place = () => {
    const a = Math.PI / 4 + yaw;
    const flat = 0.74 * (1 - tilt) + 0.02 * tilt;
    const high = 0.56 * (1 - tilt) + 1.0 * tilt;
    camera.position.set(
      look.x + Math.sin(a) * dist * flat,
      look.y - LOOK_AT.y + dist * high,
      look.z + Math.cos(a) * dist * flat,
    );
    camera.aspect = w / h;
    camera.lookAt(look);
    camera.updateProjectionMatrix();
  };
  /** Ease the camera toward its goal; k = 1 snaps. */
  const follow = (k: number) => {
    look.lerp(goalLook(), k);
    dist += (goalDistance() - dist) * k;
    tilt += ((view ? (views[view]?.tilt ?? 0) : 0) - tilt) * k;
    place();
  };
  dist = goalDistance();

  const raycaster = new THREE.Raycaster();
  const tapAt = new THREE.Vector2();

  // ---------------------------------------------------------------- his day
  let index = 0;
  let walking: { route: THREE.Vector2[]; leg: number; t: number; from: Activity; hopOff: boolean; hopOn: boolean } | null = null;
  let since = -1; // ms the current activity (or walk) began; set on first frame
  let lastMs = -1;
  const pos = new THREE.Vector2().copy(STATIONS[cycle[0]!.station].at);
  let facing = STATIONS[cycle[0]!.station].yaw;
  let lift = STATIONS[cycle[0]!.station].lift;
  let pose: Pose = poseFor(cycle[0]!.key, 0);
  let lap = 0; // angle round the park path
  // What he's doing now: a step of his day, or a visit you sent him on.
  let act: Activity = cycle[0]!;
  let visit: Activity | null = null; // asked for by a tap, taken up when he's free
  let visiting = false;
  // Little reactions to a tap.
  let waveUntil = -1;
  let anaUntil = -1;
  let petUntil = -1;
  let petNode: THREE.Object3D | null = null;
  let petBase = 0;
  if (dog) dog.visible = cycle.some((a) => a.key === "walking_arlo");

  // Chairs at desks: tucked in while he sits there, pulled back the rest of the time.
  const seats = new Map<StationKey, { node: THREE.Object3D; home: THREE.Vector3; by: THREE.Vector2 }>();
  for (const [key, st] of Object.entries(STATIONS) as Array<[StationKey, Station]>) {
    const node = st.pull ? named.get(st.pull.node) : undefined;
    if (st.pull && node) seats.set(key, { node, home: node.position.clone(), by: st.pull.by });
  }
  /** k = 0 tucked in, 1 pulled back. */
  const slideSeat = (key: StationKey, k: number) => {
    const seat = seats.get(key);
    if (seat) seat.node.position.set(seat.home.x + seat.by.x * k, seat.home.y, seat.home.z + seat.by.y * k);
  };
  for (const key of seats.keys()) slideSeat(key, key === cycle[0]!.station ? 0 : 1);

  const showProps = (key: ActivityKey | null) => {
    for (const [k, node] of Object.entries(props)) if (node) node.visible = k === key;
    const joshInBed = key === "sleeping" && act.station === "bed";
    duvet.visible = joshInBed || anaAt === "sleeping";
    lumpJosh.visible = joshInBed;
    lumpAna.visible = anaAt === "sleeping";
    bedDay.visible = !duvet.visible;
    bedDressing.visible = shown.has("unlock_bed") && !duvet.visible;
    phoneGlow.intensity = key === "scrolling" ? 0.5 + 0.5 * light.phoneGlow : 0;
  };
  showProps(cycle[0]!.key);
  opts.onActivity?.(act.label);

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
    if (walking) {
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
        walking = null;
        pos.copy(STATIONS[act.station].at);
        since = ms;
        showProps(act.key);
        opts.onActivity?.(act.label);
        target = poseFor(act.key, 0);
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
          lift += (0 - lift) * Math.min(1, dt * 8);
          target = walkPose(t * 9);
        }
      }
    } else if (ON_TRACK.has(act.key)) {
      // Round the park path, anticlockwise seen from above.
      const speed = act.key === "jogging" ? 1.7 : 1.0;
      lap += (dt * speed) / TRACK.r;
      pos.set(TRACK.x + Math.cos(lap) * TRACK.r, TRACK.z - Math.sin(lap) * TRACK.r);
      facing = Math.atan2(-Math.sin(lap), -Math.cos(lap));
      lift = 0;
      target = poseFor(act.key, t);
      if (dog && act.key === "walking_arlo") {
        // Arlo trots ahead of him on the same path, turned along it.
        const a = lap + 0.78;
        dog.position.set(TRACK.x + Math.cos(a) * TRACK.r, Math.abs(Math.sin(t * 9)) * 0.05, TRACK.z - Math.sin(a) * TRACK.r);
        dog.rotation.y = Math.atan2(-Math.sin(a), -Math.cos(a));
      }
    } else {
      const st = STATIONS[act.station];
      turnToward(st.yaw, Math.min(1, dt * 6));
      lift += (st.lift - lift) * Math.min(1, dt * 6);
      target = poseFor(act.key, t);
      // Moving on: to the thing you tapped, back from it, or to the next step of his day.
      let next: Activity | null = null;
      if (visit) {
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
        const route = routeBetween(prev.station, next.station, HUBS[opts.scene ?? "room"] ?? HUBS.room!);
        act = next;
        since = ms;
        if (route.length > 1 && prev.station !== next.station) {
          const a = STATIONS[prev.station];
          const b = STATIONS[next.station];
          walking = {
            route,
            leg: 0,
            t: 0,
            from: prev,
            hopOff: a.hop !== undefined && a.at.distanceTo(a.exit) > 0.05,
            hopOn: b.hop !== undefined && b.at.distanceTo(b.exit) > 0.05,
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
    // Under the covers: only his head shows once he's lying down.
    const hide = lying > 0.5 && duvet.visible;
    if (hide !== bodyHidden) {
      bodyHidden = hide;
      for (const mesh of joshBody) mesh.visible = !hide;
    }
    armL.rotation.set(pose.armLx, 0, pose.armLz);
    armR.rotation.set(pose.armRx, 0, pose.armRz);
    legL.rotation.x = pose.legL;
    legR.rotation.x = pose.legR;
    headNode.rotation.x = headBase + pose.head;
    headNode.rotation.y = pose.turn;
    // Eyes drop to the page or the screen.
    const down = !walking && pose.lie < 0.5 && (props.reading?.visible || props.scrolling?.visible) ? 1 : 0;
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
    holdProp(waving ? undefined : props.scrolling, armL, armR, HOLD.phone);
    // Breathing when he's still.
    const still = walking ? 0 : 1;
    josh.scale.y = 1 + 0.012 * still * Math.sin((ms / 1000) * 1.7);
    if (ana) {
      const base = ana.userData.baseScaleY ?? (ana.userData.baseScaleY = ana.scale.y);
      ana.scale.y = base * (1 + 0.012 * Math.sin((ms / 1000) * 1.5 + 1.3));
      if (anaHead && anaAt === "reading") anaHead.rotation.x = anaHeadBase + 0.28 + 0.03 * Math.sin((ms / 1000) * 0.4);
    }
    // The screen's light sits on the phone, between it and his face.
    if (phoneGlow.intensity > 0 && props.scrolling) {
      props.scrolling.getWorldPosition(phoneGlow.position);
      phoneGlow.position.y += 0.12;
      phoneGlow.position.x -= Math.sin(facing) * 0.12;
      phoneGlow.position.z -= Math.cos(facing) * 0.12;
    }
  };

  let camMs = -1;
  return {
    setYaw: (radians) => {
      yaw = radians;
      place();
    },
    setClose: (value, snap = false) => {
      zoom = value ? 1 : 0;
      view = null;
      if (snap) follow(1);
    },
    setZoom: (value, snap = false) => {
      zoom = Math.max(0, Math.min(ZOOM_MAX, value));
      view = null;
      if (snap) follow(1);
    },
    getZoom: () => (view ? (views[view]?.zoom ?? zoom) : zoom),
    setView: (value, snap = false) => {
      view = value && views[value] ? value : null;
      if (snap) follow(1);
    },
    views: Object.keys(views) as ViewKey[],
    tap: (x, y, ms) => {
      camera.updateMatrixWorld();
      pivot.updateMatrixWorld(true);
      raycaster.setFromCamera(tapAt.set(x, y), camera);
      const hit = raycaster.intersectObject(pivot, true).find((h) => {
        for (let n: THREE.Object3D | null = h.object; n; n = n.parent) if (!n.visible) return false;
        return true;
      });
      if (!hit) return null;
      const asleep = act.key === "sleeping";
      for (let n: THREE.Object3D | null = hit.object; n; n = n.parent) {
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
        if (n.name === "window") return { message: "", peek: true };
        const go = TAP_STATIONS[n.name];
        if (go) {
          if (go.station === "arlo" || n.name === "park_arlo") {
            petNode = n;
            if (ms > petUntil) petBase = n.position.y;
            petUntil = ms + 900;
          }
          if (asleep) return { message: "He's asleep. Try again in the morning." };
          if (!opts.motion) return { message: "That's where he does this: " + go.label.toLowerCase() + "." };
          if (ON_TRACK.has(act.key) || act.key === "driving") return null;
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
    snapshot: () => {
      renderer.render(scene, camera);
      return canvas.toDataURL("image/jpeg", 0.92);
    },
    resize: (nw, nh) => {
      w = nw;
      h = nh;
      renderer.setSize(nw, nh, false);
      place();
    },
    frame: (ms) => {
      if (opts.motion) step(ms);
      apply(opts.motion ? ms : 0);
      const dt = camMs < 0 || !opts.motion ? 1 : Math.min(0.1, (ms - camMs) / 1000);
      camMs = ms;
      follow(dt >= 1 ? 1 : 1 - Math.exp(-dt * 2.2));
      renderer.render(scene, camera);
    },
    dispose: () => {
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const m = mesh.material;
          for (const material of Array.isArray(m) ? m : [m]) material.dispose();
        }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
