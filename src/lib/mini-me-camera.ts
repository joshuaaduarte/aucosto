// How the 3D view of Mini Josh's world moves: turning, sliding and zooming a
// model, the way CAD software does it (Josh, 2026-12-29: "almost like a 3d
// model in cad software is what it should feel like. Smooth and fast").
//
// Three rules make it feel that way, and the tests hold them:
// - what you grab stays under the cursor while you slide or zoom;
// - the view goes exactly where the hand goes, with no easing in between;
// - nothing stops you until you'd be under the floor or far off the place.
//
// Pure maths, no three.js. A view is in the floor plan's units (HOME_PLAN), so
// it means the same from any room. The scene draws it (room-live-scene.ts) and
// the hands are read in me/_components/room-controls.ts.

import { HOME_PLAN, type Spot } from "@/lib/mini-me-scenes";
import type { HomeRoom, SceneKey } from "@/lib/mini-me-routine";

export type Vec = readonly [number, number, number];
/** What the camera looks at, from how far, turned how much (0 = the usual corner view) and from how high up (radians). */
export type View = { look: Vec; far: number; yaw: number; rise: number };

export const FOV = 26;
const HALF = Math.tan((FOV * Math.PI) / 360);
/** From just over the floor to straight down. */
export const RISE_LIMITS = [0.03, 1.55] as const;
/** The nearest you can get to what you're zooming at. */
export const NEAREST = 4.5;

export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Which way is right, up and ahead for this view. */
export function axes({ yaw, rise }: Pick<View, "yaw" | "rise">): { right: Vec; up: Vec; ahead: Vec } {
  const a = Math.PI / 4 + yaw;
  const [sa, ca, sr, cr] = [Math.sin(a), Math.cos(a), Math.sin(rise), Math.cos(rise)];
  return { right: [ca, 0, -sa], up: [-sa * sr, cr, -ca * sr], ahead: [-sa * cr, -sr, -ca * cr] };
}

/** Where the camera stands. */
export const eye = (view: View): Vec => add(view.look, axes(view).ahead, -view.far);

/** The way a point on the picture looks: x and y in -1..1, up positive; `shape` = width / height. Its length is 1 along the view. */
export function ray(view: View, x: number, y: number, shape: number): Vec {
  const { right, up, ahead } = axes(view);
  return add(add(ahead, right, x * HALF * shape), up, y * HALF);
}

/** How far ahead of the camera a point is. */
export const depthOf = (view: View, point: Vec) => dot(add(point, eye(view), -1), axes(view).ahead);

/** Turn round what's being looked at. */
export const orbit = (view: View, yaw: number, rise: number): View => ({ ...view, yaw: view.yaw + yaw, rise: clamp(view.rise + rise, ...RISE_LIMITS) });

/** Turn on the spot round a point (two fingers twisting). */
export function twist(view: View, yaw: number, at: Vec): View {
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const [x, y, z] = add(view.look, at, -1);
  return { ...view, yaw: view.yaw + yaw, look: add(at, [x * c + z * s, y, z * c - x * s]) };
}

/** Slide by a share of the picture's height (right and up positive), so that something `depth` away keeps up with the hand. */
export function slide(view: View, x: number, y: number, depth = view.far): View {
  const { right, up } = axes(view);
  const k = 2 * HALF * depth;
  return { ...view, look: add(add(view.look, right, -x * k), up, -y * k) };
}

/** Come nearer (times < 1) or back off (times > 1) with `at` staying where it is on the picture. */
export function zoom(view: View, times: number, at: Vec, farthest: number): View {
  const depth = Math.max(0.1, depthOf(view, at));
  const next = clamp(depth * times, Math.min(depth, NEAREST), Math.max(depth, farthest));
  const from = eye(view);
  const stand = add(at, add(from, at, -1), next / depth);
  // From here on the view turns round something as far off as what was zoomed at.
  return { ...view, far: next, look: add(stand, axes(view).ahead, next) };
}

/**
 * Keep hold of the place while sliding: what's looked at stays within the box.
 * Zooming can leave it outside (the view then turns round something nearer or
 * farther), and that never pulls the picture back: it only can't go further out.
 */
export function hold(view: View, box: Bounds, was: View): View {
  const look = view.look.map((v, i) => clamp(v, Math.min(box[0][i]!, was.look[i]!), Math.max(box[1][i]!, was.look[i]!))) as unknown as Vec;
  return { ...view, look };
}

export type Bounds = readonly [min: Vec, max: Vec];
export const HOME_BOUNDS: Bounds = [
  [-17, -1, -15],
  [9, 10, 7],
];
export const PLACE_BOUNDS: Bounds = [
  [-6.5, -1, -6.5],
  [6.5, 7, 6.5],
];

/** Part of the way from one view to another, the short way round. */
export function between(from: View, to: View, k: number): View {
  const turn = Math.PI * 2;
  let yaw = (to.yaw - from.yaw) % turn;
  if (yaw > Math.PI) yaw -= turn;
  if (yaw < -Math.PI) yaw += turn;
  return {
    look: add(from.look, add(to.look, from.look, -1), k),
    // Even steps of nearer and farther read as one speed.
    far: from.far * (to.far / from.far) ** k,
    yaw: from.yaw + yaw * k,
    rise: from.rise + (to.rise - from.rise) * k,
  };
}

/** Close enough to its goal that nobody could tell. */
export const arrived = (from: View, to: View) => {
  const b = between(from, to, 1);
  return Math.abs(b.yaw - from.yaw) < 0.002 && Math.abs(to.rise - from.rise) < 0.002 && Math.abs(to.far / from.far - 1) < 0.002 && Math.hypot(...add(to.look, from.look, -1)) < 0.01;
};

/** Where a line of sight first meets one of these boxes, as a distance along it. */
export function hitBox(from: Vec, way: Vec, min: Vec, max: Vec): number | null {
  let near = -Infinity;
  let far = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const d = way[i]!;
    if (Math.abs(d) < 1e-9) {
      if (from[i]! < min[i]! || from[i]! > max[i]!) return null;
      continue;
    }
    const a = (min[i]! - from[i]!) / d;
    const b = (max[i]! - from[i]!) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far && near > 0.05 ? near : null;
}

/** The floors of his home, one box each, on the plan. The loft's is a storey up. */
const FLOORS: ReadonlyArray<{ room: HomeRoom | null; x: Spot; z: Spot; y: number }> = [
  { room: "loft", x: [-5, 7], z: [-13.2, -5.2], y: 5.2 },
  { room: "living", x: [-5, 5], z: [-5, 5], y: 0 },
  { room: "kitchen", x: [-5, 7], z: [-13.2, -5], y: 0 },
  { room: "bedroom", x: [-15.2, -5], z: [-5, 5], y: 0 },
  { room: "bath", x: [-10.5, -5], z: [-13.2, -6.6], y: 0 },
  // The walk-in closet and the little hall.
  { room: "bedroom", x: [-15.2, -10.6], z: [-13, -5], y: 0 },
  { room: null, x: [-10.6, -5], z: [-6.6, -5], y: 0 },
];

/** The floor a line of sight lands on, and the room it belongs to. `skip` = a room that's only an outline just now. */
export function floorAt(from: Vec, way: Vec, skip?: HomeRoom): { room: HomeRoom | null; far: number } | null {
  let best: { room: HomeRoom | null; far: number } | null = null;
  for (const f of FLOORS) {
    if (skip && f.room === skip) continue;
    const far = hitBox(from, way, [f.x[0], f.y - 0.3, f.z[0]], [f.x[1], f.y, f.z[1]]);
    if (far !== null && (!best || far < best.far)) best = { room: f.room, far };
  }
  return best;
}

/** A wall that can stand between you and a room: rooms have them on the left (x) and at the back (z), `at` = its outer face from the room's middle. */
export type Wall = { axis: "x" | "z"; at: number };
export const wallsOf = (room: SceneKey | "hall"): Wall[] =>
  room === "hall" || room === "park" || room === "car"
    ? []
    : [
        // The bathroom is the narrow one.
        { axis: "x", at: room === "bath" ? -2.7 : -5 },
        { axis: "z", at: -5 },
        // The walk-in closet's.
        ...(room === "bedroom" ? [{ axis: "z", at: -13 } as const] : []),
      ];
/** You're on its outer side, looking at its back. */
export function behindWall(room: SceneKey | "hall", wall: Wall, from: Vec): boolean {
  const [px, , pz] = room in HOME_PLAN ? HOME_PLAN[room as HomeRoom] : ([0, 0, 0] as const);
  return wall.axis === "x" ? from[0] < px + wall.at : from[2] < pz + wall.at;
}

/** How far in front of the room being looked at another one stands, toward you. */
export function inFront(room: HomeRoom, other: HomeRoom, yaw: number): number {
  const a = Math.PI / 4 + yaw;
  return Math.sin(a) * (HOME_PLAN[other][0] - HOME_PLAN[room][0]) + Math.cos(a) * (HOME_PLAN[other][2] - HOME_PLAN[room][2]);
}
/** Another room folds away when it stands in front of the one being looked at; the loft sooner, up there it hides more. */
export const foldsAway = (room: HomeRoom, other: HomeRoom, yaw: number) => inFront(room, other, yaw) > (other === "loft" ? 3 : 6.6);

/** Which place you've arrived at after moving about: the whole home from far off, else the room in the middle of the picture. */
export function placeFor(now: HomeRoom | "home", far: number, under: HomeRoom | null, distance: { room: number; home: number }): HomeRoom | "home" {
  const line = Math.sqrt(distance.room * distance.home);
  if (far > line * 1.06) return "home";
  if (now === "home" && far > line * 0.92) return "home";
  return under ?? now;
}
