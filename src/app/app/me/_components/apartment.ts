// The rest of the home round the room on screen. His five rooms and the hall
// between them stand on one floor plan (HOME_PLAN in src/lib/mini-me-scenes.ts),
// so from any room you see the ones beside it, and the whole home is the same
// scene seen from further off.
//
// A neighbour is only looked at, never used: its things are switched as they
// would be in the room itself, then melted into one mesh per material, so four
// extra rooms cost a phone about as much as one. They stay in memory between
// rooms; going next door doesn't build them again.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SWITCHABLE_PIECES, type RoomLight } from "@/lib/mini-me-look";
import type { AnaActivity, SceneKey } from "@/lib/mini-me-routine";
import { decorOffset, DECOR_ITEMS, GLASS_PARTS, ON_WALL_TOPS, WALL_TOPS, type HomePart, type Layout } from "@/lib/mini-me-scenes";
import { wallsOf, type Wall } from "@/lib/mini-me-camera";
import { copyOf } from "./room-stage";
import { dressSurfaces } from "./room-surfaces";

export const CLOUDS: Record<RoomLight["time"], string> = { dawn: "#FFE3DA", day: "#FFFFFF", golden: "#FFDDBE", night: "#59608C" };

/** Paint the sky in its windows for the hour. */
export function paintSky(material: THREE.MeshStandardMaterial | undefined, light: RoomLight) {
  if (material?.name === "sky") {
    material.color.set(light.sky);
    material.emissive.set(light.sky);
    material.emissiveIntensity = 0.9;
  }
  if (material?.name === "cloud") material.color.set(CLOUDS[light.time]);
}

export type NeighbourLook = {
  pieces: string[];
  light: RoomLight;
  layout: Layout;
  /** Ana in the bedroom: asleep, she has the duvet up. */
  ana: AnaActivity | null;
  /** Only the outline of its floor, seen through: it stands over the room on screen. */
  glass?: boolean;
};

const SWITCHABLE = new Set<string>(SWITCHABLE_PIECES);
/** What a room looks like when nobody but Ana is in it. */
function atRest(name: string, look: NeighbourLook): boolean | null {
  // Seen over from another room: inner walls are cut low.
  if (WALL_TOPS.test(name) || (ON_WALL_TOPS.has(name))) return false;
  const asleep = look.ana === "sleeping";
  switch (name) {
    case "sun":
      return !look.light.night;
    case "moon":
      return look.light.night;
    case "shower_shut":
    case "sleep_lump_josh":
    case "sleep_flat_ana":
      return false;
    case "sleep_duvet":
    case "sleep_lump_ana":
    case "sleep_flat_josh":
      return asleep;
    case "bed_day":
      return !asleep;
    case "unlock_bed":
      return !asleep && look.pieces.includes(name);
    default:
      return SWITCHABLE.has(name) ? look.pieces.includes(name) : null;
  }
}

/** Pieces sit one level under the scene's own root node. */
function piecesRoot(room: THREE.Object3D): THREE.Object3D {
  let root = room;
  while (root.children.length === 1 && root.children[0]!.children.length > 0) root = root.children[0]!;
  return root;
}

/** A tall wall with everything that hangs on it. It folds down when you go round behind it. */
export type Shell = { wall: Wall; node: THREE.Object3D };
/** How far off its wall's outer face a thing can reach and still hang on it (a shelf up off the floor, further), and how low a wall can stay up. */
const HANGS = 0.95;
const SHELF = { reach: 2.2, from: 1.6 };
const LOW = 1.9;

/** Gather a room's walls into shells (`room` stands at its own middle, not yet in the scene). */
export function shellsOf(room: THREE.Object3D, name: SceneKey | HomePart): Shell[] {
  room.updateMatrixWorld(true);
  const root = piecesRoot(room);
  const shells = wallsOf(name).map((wall) => ({ wall, node: new THREE.Group() }));
  const box = new THREE.Box3();
  for (const piece of [...root.children]) {
    box.setFromObject(piece);
    if (box.isEmpty() || box.max.y < LOW) continue;
    const on = shells.find(({ wall }) => box.min[wall.axis] > wall.at - 0.4 && box.max[wall.axis] < wall.at + (box.min.y > SHELF.from ? SHELF.reach : HANGS));
    on?.node.add(piece);
  }
  for (const [i, { node }] of shells.entries()) {
    node.name = `shell_${i}`;
    root.add(node);
  }
  return shells;
}

/** One mesh per material out of everything that shows under `root`, in root's own space. */
function melt(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const piles = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const walk = (node: THREE.Object3D) => {
    if (!node.visible) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      const from = mesh.geometry;
      const flat = new THREE.BufferGeometry();
      // Plain numbers, whatever the file packed them as.
      for (const [name, size] of [["position", 3], ["normal", 3], ["detail", 4], ["detailNormal", 3]] as const) {
        const a = from.getAttribute(name);
        if (!a) continue;
        const out = new Float32Array(a.count * size);
        for (let i = 0; i < a.count; i += 1) for (let k = 0; k < size; k += 1) out[i * size + k] = a.getComponent(i, k);
        flat.setAttribute(name, new THREE.BufferAttribute(out, size));
      }
      if (from.index) flat.setIndex(Array.from(from.index.array));
      else flat.setIndex(Array.from({ length: from.getAttribute("position").count }, (_, i) => i));
      flat.applyMatrix4(mesh.matrixWorld);
      const material = mesh.material as THREE.Material;
      piles.set(material, [...(piles.get(material) ?? []), flat]);
    }
    node.children.forEach(walk);
  };
  walk(root);
  const out = new THREE.Group();
  for (const [material, parts] of piles) {
    // A shape two materials share can carry grain only one of them uses.
    for (const name of ["detail", "detailNormal"]) if (parts.some((g) => !g.hasAttribute(name))) parts.forEach((g) => g.deleteAttribute(name));
    const geometry = mergeGeometries(parts);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, material);
    geometry.userData.kept = "home";
    mesh.castShadow = material.name !== "glass" && material.name !== "lens";
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

/** Rooms already melted this visit, the newest look of each. */
const melted = new Map<string, { key: string; group: Promise<THREE.Group> }>();

/** A room as a neighbour: a fresh stand-in each time, sharing the shapes kept here. */
export async function loadNeighbour(part: HomePart, look: NeighbourLook): Promise<THREE.Group> {
  const slot = look.glass ? `${part} glass` : part;
  const key = JSON.stringify([look.pieces, look.light.time, look.light.sky, part === "bedroom" ? look.ana : null, look.layout]);
  const had = melted.get(slot);
  if (had?.key === key) return standIn(await had.group);
  const group = build(part, look);
  melted.set(slot, { key, group });
  group.catch(() => melted.delete(slot));
  void had?.group.then(drop, () => {});
  return standIn(await group);
}

function standIn(group: THREE.Group): THREE.Group {
  const copy = group.clone();
  // A copy forgets that taps go through it.
  copy.children.forEach((part, i) => (part.raycast = group.children[i]!.raycast));
  return copy;
}

async function build(part: HomePart, look: NeighbourLook): Promise<THREE.Group> {
  const room = await copyOf(part);
  room.traverse((node) => {
    const show = atRest(node.name, look);
    if (show !== null) node.visible = show;
    paintSky((node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined, look.light);
  });
  for (const item of DECOR_ITEMS) {
    if (item.scene !== part) continue;
    const [dx, dz] = decorOffset(item.name, look.layout);
    for (const name of [item.name, ...(item.twins ?? [])]) {
      const node = room.getObjectByName(name);
      if (node) node.position.set(node.position.x + dx, node.position.y, node.position.z + dz);
    }
  }
  if (look.glass) {
    for (const node of piecesRoot(room).children) if (!GLASS_PARTS.test(node.name)) node.visible = false;
  } else dressSurfaces(room);
  // Its tall walls apart from the rest, so they can fold.
  const walls = look.glass ? [] : shellsOf(room, part).map(({ node }) => {
    const wall = melt(node);
    node.removeFromParent();
    wall.name = node.name;
    return wall;
  });
  const group = melt(room);
  if (walls.length > 0) group.add(...walls);
  if (look.glass) {
    const box = new THREE.Box3().setFromObject(group);
    group.clear();
    const slab = new THREE.BoxGeometry(...box.getSize(new THREE.Vector3()).toArray());
    const edges = new THREE.EdgesGeometry(slab);
    slab.userData.kept = edges.userData.kept = "home";
    const tint = look.light.night ? "#C9D2FF" : "#FFFFFF";
    group.add(
      new THREE.Mesh(slab, new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.07, depthWrite: false })),
      new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: tint, transparent: true, opacity: 0.75, depthWrite: false })),
    );
    for (const part of group.children) {
      box.getCenter(part.position);
      // A tap goes through it.
      part.raycast = () => {};
    }
  }
  group.name = `home_${part}${look.glass ? "_glass" : ""}`;
  return group;
}

function drop(group: THREE.Group) {
  group.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.geometry) return;
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });
}

/** Leaving the page: give back the graphics memory; the shapes stay for the next visit. */
export function restNeighbours() {
  for (const { group } of melted.values()) void group.then(drop, () => {});
}
