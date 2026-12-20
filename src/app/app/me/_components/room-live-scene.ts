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
  /** Told when he starts an activity (index into cycle) or sets off walking (-1). */
  onActivity?: (index: number) => void;
};

export type LiveRoomHandle = {
  setYaw: (radians: number) => void;
  /** Close up (the camera follows him) or the whole room. Eases over; snaps when not animating. */
  setClose: (close: boolean, snap?: boolean) => void;
  resize: (width: number, height: number) => void;
  /** Move him on to `ms` and draw one frame. */
  frame: (ms: number) => void;
  dispose: () => void;
};

// Blender's Z-up room in three's Y-up: (x, y, z) -> (x, z, -y). He faces
// +Z when yaw is 0.
const LAMP = new THREE.Vector3(-4.1, 3.15, 3.6);
const FAIRY = new THREE.Vector3(0, 5.0, -4.0);
const BENCH = new THREE.Vector3(2.6, 2.2, -3.4);
const MONITOR = new THREE.Vector3(-1.5, 2.0, -3.4);
const PRINTER = new THREE.Vector3(0.72, 1.6, -3.6);
const LOOK_AT = new THREE.Vector3(0.2, 1.9, 0);
const HUB = new THREE.Vector2(0.5, 0.3);

type Station = {
  /** Where he stands or sits (x, z) and which way he faces. */
  at: THREE.Vector2;
  yaw: number;
  /** A floor point he walks to first (in front of furniture). */
  exit: THREE.Vector2;
  /** Lift when sitting (bean bag, bed edge) or lying. */
  lift: number;
};

const STATIONS: Record<StationKey, Station> = {
  desk: { at: new THREE.Vector2(-1.4, -3.0), yaw: Math.PI - 0.45, exit: new THREE.Vector2(-0.35, -2.2), lift: 0.04 },
  printer: { at: new THREE.Vector2(0.55, -2.9), yaw: Math.PI - 0.6, exit: new THREE.Vector2(0.72, -2.0), lift: 0 },
  bench: { at: new THREE.Vector2(2.5, -2.45), yaw: Math.PI - 0.6, exit: new THREE.Vector2(2.4, -1.6), lift: 0 },
  beanbag: { at: new THREE.Vector2(3.35, -0.55), yaw: -Math.PI * 0.12, exit: new THREE.Vector2(2.1, 0.2), lift: 0.3 },
  arlo: { at: new THREE.Vector2(2.15, 1.25), yaw: 0.95, exit: new THREE.Vector2(1.4, 0.7), lift: -0.58 },
  // The double bed: his side is the one nearer the room, Ana's by the wall.
  bed: { at: new THREE.Vector2(-1.65, 2.1), yaw: 0, exit: new THREE.Vector2(-0.2, 0.9), lift: 1.85 },
  bedside: { at: new THREE.Vector2(-1.0, 0.55), yaw: Math.PI / 2, exit: new THREE.Vector2(0.2, 0.55), lift: 0.78 },
  center: { at: new THREE.Vector2(0.6, 0.5), yaw: Math.PI / 4, exit: new THREE.Vector2(0.6, 0.5), lift: 0 },
  // Office (public/mini-me/office.glb).
  office_desk: { at: new THREE.Vector2(-1.4, -2.5), yaw: Math.PI - 0.45, exit: new THREE.Vector2(-0.2, -1.5), lift: 0.04 },
  whiteboard: { at: new THREE.Vector2(-3.5, 1.0), yaw: -Math.PI / 2 + 0.35, exit: new THREE.Vector2(-2.4, 1.0), lift: 0 },
  coffee: { at: new THREE.Vector2(3.3, -2.95), yaw: Math.PI - 0.4, exit: new THREE.Vector2(2.8, -1.9), lift: 0 },
  meeting: { at: new THREE.Vector2(0.45, 1.9), yaw: Math.PI / 2, exit: new THREE.Vector2(0.3, 0.6), lift: 0 },
  // Car (public/mini-me/car.glb): the car stays put and the street slides by.
  driver_seat: { at: new THREE.Vector2(-0.3, 0.5), yaw: Math.PI / 2, exit: new THREE.Vector2(-0.3, 0.5), lift: 0.36 },
  // Park (public/mini-me/park.glb): he goes round the path.
  track: { at: new THREE.Vector2(3.4, 0.3), yaw: Math.PI, exit: new THREE.Vector2(3.4, 0.3), lift: 0 },
};

/** The park path: a circle he jogs or walks round (x, z centre and radius). */
const TRACK = { x: 0.3, z: 0.3, r: 3.1 };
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
  reading: { at: new THREE.Vector2(-3.7, -0.3), yaw: 0, lift: 0.86 },
  sleeping: { at: new THREE.Vector2(-3.85, 1.85), yaw: 0, lift: 1.8 },
};

const WALK_SPEED = 1.7; // room units per second

/** Joint angles for one moment. Arms/legs: x swings forward (negative), z out to the side. */
type Pose = {
  armLx: number;
  armLz: number;
  armRx: number;
  armRz: number;
  legL: number;
  legR: number;
  head: number;
  lie: number;
  bob: number;
};

const REST: Pose = { armLx: 0, armLz: -0.06, armRx: 0, armRz: 0.06, legL: 0, legR: 0, head: 0, lie: 0, bob: 0 };

function poseFor(key: ActivityKey, t: number): Pose {
  const p = { ...REST };
  const sin = Math.sin;
  switch (key) {
    case "working": // sitting at the desk, typing
      p.legL = p.legR = -1.45;
      p.armLx = -1.05 + 0.07 * sin(t * 13);
      p.armRx = -1.05 + 0.07 * sin(t * 13 + 2.2);
      p.armLz = 0.18;
      p.armRz = -0.18;
      p.head = 0.06 + 0.04 * sin(t * 0.5);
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
      p.armLx = -0.95;
      p.armLz = 0.25;
      p.armRx = -2.3 + 1.05 * swing;
      p.head = 0.22;
      break;
    }
    case "tinkering":
      p.armLx = -1.0 + 0.08 * sin(t * 5);
      p.armRx = -1.0 + 0.08 * sin(t * 5 + 1.5);
      p.armLz = 0.2;
      p.armRz = -0.2;
      p.head = 0.25;
      break;
    case "reading": // in the bean bag, book up, a page now and then
      p.legL = p.legR = -1.25;
      p.armLx = p.armRx = -1.15;
      p.armLz = 0.42;
      p.armRz = -0.42 + 0.25 * Math.max(0, sin(t * 0.6) - 0.9) * 10;
      p.head = 0.28;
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
      p.head = -0.05;
      p.bob = 0.03 * sin(t * 1.1);
      break;
    case "scrolling": // on the bed edge, head down over the phone
      p.legL = p.legR = -1.2;
      p.armLx = p.armRx = -1.25;
      p.armLz = 0.42;
      p.armRz = -0.42;
      p.head = 0.32 + 0.03 * sin(t * 2.1);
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
      p.armRx = -1.6 + 0.12 * sin(t * 4);
      p.armRz = 0.25 + 0.1 * sin(t * 2.5);
      p.head = -0.05;
      break;
    case "coffee": // mug held up
      p.armRx = -1.25 + 0.25 * Math.max(0, sin(t * 0.8));
      p.armRz = -0.3;
      p.head = 0.05;
      break;
    case "meeting": // sitting, talking with his hands now and then
      p.legL = p.legR = -1.45;
      p.armLx = -0.7 + 0.2 * Math.max(0, sin(t * 1.7));
      p.armRx = -0.7 + 0.2 * Math.max(0, sin(t * 1.7 + 1));
      p.armLz = 0.15;
      p.armRz = -0.15;
      p.head = 0.02 * sin(t * 2);
      break;
    case "driving":
      p.legL = p.legR = -1.4;
      p.armLx = p.armRx = -1.2;
      p.armLz = 0.25 + 0.08 * sin(t * 0.7);
      p.armRz = -0.25 + 0.08 * sin(t * 0.7);
      p.head = -0.02;
      p.bob = 0.02 * Math.abs(sin(t * 6));
      break;
    case "jogging":
      return runPose(t * 12, 0.85);
    case "walking":
    case "walking_arlo":
      return walkPose(t * 7.5);
  }
  return p;
}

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

function routeBetween(from: StationKey, to: StationKey): THREE.Vector2[] {
  const a = STATIONS[from];
  const b = STATIONS[to];
  const pts = [a.at, a.exit, HUB, b.exit, b.at].map((v) => v.clone());
  // Drop points that repeat (center's exit is itself).
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1] as THREE.Vector2) > 0.05);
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
        /^(arm|leg)_[lr]_pivot$|^prop_|^head$|^sleep_duvet$|^park_arlo$|^scroll$|^car$|^wheel_/.test(node.name) &&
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
  let bodyHidden = false;
  const props: Partial<Record<ActivityKey, THREE.Object3D>> = {
    scrolling: joint("prop_phone"),
    reading: joint("prop_book"),
    woodworking: joint("prop_hammer"),
  };
  const duvet = joint("sleep_duvet");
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
    monitor.position.copy(opts.scene === "office" ? new THREE.Vector3(-1.4, 2.0, -3.1) : MONITOR);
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
  let close = true;
  const look = LOOK_AT.clone();
  let dist = 0;
  const lookGoal = new THREE.Vector3();
  const fullDistance = () => 27 * Math.max(1, 1.36 / Math.max(0.6, w / h));
  const goalDistance = () => (close ? 16 * Math.max(1, 1.1 / Math.max(0.6, w / h)) : fullDistance());
  const goalLook = () => {
    if (!close) return lookGoal.copy(LOOK_AT);
    // Stay inside the room so the frame never swings out past a wall.
    const x = Math.max(-2.6, Math.min(2.6, josh.position.x));
    const z = Math.max(-2.8, Math.min(2.6, josh.position.z));
    return lookGoal.set(x, 1.75 + josh.position.y * 0.7, z);
  };
  const place = () => {
    const a = Math.PI / 4 + yaw;
    camera.position.set(
      look.x + Math.sin(a) * dist * 0.74,
      look.y - LOOK_AT.y + dist * 0.56,
      look.z + Math.cos(a) * dist * 0.74,
    );
    camera.aspect = w / h;
    camera.lookAt(look);
    camera.updateProjectionMatrix();
  };
  /** Ease the camera toward its goal; k = 1 snaps. */
  const follow = (k: number) => {
    look.lerp(goalLook(), k);
    dist += (goalDistance() - dist) * k;
    place();
  };
  dist = goalDistance();

  // ---------------------------------------------------------------- his day
  let index = 0;
  let walking: { route: THREE.Vector2[]; leg: number; t: number } | null = null;
  let since = -1; // ms the current activity (or walk) began; set on first frame
  let lastMs = -1;
  const pos = new THREE.Vector2().copy(STATIONS[cycle[0]!.station].at);
  let facing = STATIONS[cycle[0]!.station].yaw;
  let lift = STATIONS[cycle[0]!.station].lift;
  let pose: Pose = poseFor(cycle[0]!.key, 0);
  let lap = 0; // angle round the park path
  if (dog) dog.visible = cycle.some((a) => a.key === "walking_arlo");

  const showProps = (key: ActivityKey | null) => {
    for (const [k, node] of Object.entries(props)) if (node) node.visible = k === key;
    duvet.visible = (key === "sleeping" && STATIONS[cycle[index]!.station] === STATIONS.bed) || anaAt === "sleeping";
    phoneGlow.intensity = key === "scrolling" ? 2.2 + 2 * light.phoneGlow : 0;
  };
  showProps(cycle[0]!.key);
  opts.onActivity?.(0);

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
    const act = cycle[index]!;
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
        opts.onActivity?.(index);
        target = poseFor(act.key, 0);
      } else {
        const a = walking.route[walking.leg]!;
        const b = walking.route[walking.leg + 1]!;
        pos.lerpVectors(a, b, walking.t);
        turnToward(Math.atan2(b.x - a.x, b.y - a.y), Math.min(1, dt * 10));
        lift += (0 - lift) * Math.min(1, dt * 8);
        target = walkPose(t * 9);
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
        const a = lap - 0.32;
        const r = TRACK.r + 0.55;
        dog.position.set(TRACK.x + Math.cos(a) * r, Math.abs(Math.sin(t * 9)) * 0.05, TRACK.z - Math.sin(a) * r);
        dog.rotation.y = facing;
      }
    } else {
      const st = STATIONS[act.station];
      turnToward(st.yaw, Math.min(1, dt * 6));
      lift += (st.lift - lift) * Math.min(1, dt * 6);
      target = poseFor(act.key, t);
      if (cycle.length > 1 && t > act.seconds) {
        const nextIndex = (index + 1) % cycle.length;
        const next = cycle[nextIndex]!;
        const route = routeBetween(act.station, next.station);
        index = nextIndex;
        since = ms;
        if (route.length > 1 && act.station !== next.station) {
          walking = { route, leg: 0, t: 0 };
          showProps(null);
          opts.onActivity?.(-1);
        } else {
          showProps(next.key);
          opts.onActivity?.(index);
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
    josh.position.set(pos.x, 0.02 + lift + pose.bob, pos.y);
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
    // Breathing when he's still.
    const still = walking ? 0 : 1;
    josh.scale.y = 1 + 0.012 * still * Math.sin((ms / 1000) * 1.7);
    if (ana) {
      const base = ana.userData.baseScaleY ?? (ana.userData.baseScaleY = ana.scale.y);
      ana.scale.y = base * (1 + 0.012 * Math.sin((ms / 1000) * 1.5 + 1.3));
      if (anaHead && anaAt === "reading") anaHead.rotation.x = anaHeadBase + 0.28 + 0.03 * Math.sin((ms / 1000) * 0.4);
    }
    if (phoneGlow.intensity > 0) phoneGlow.position.set(pos.x + Math.sin(facing) * 0.9, 2.3 + lift, pos.y + Math.cos(facing) * 0.9);
  };

  let camMs = -1;
  return {
    setYaw: (radians) => {
      yaw = radians;
      place();
    },
    setClose: (value, snap = false) => {
      close = value;
      if (snap) follow(1);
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
