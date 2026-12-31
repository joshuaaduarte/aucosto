// How Mini Josh moves at each thing he does. One rule: the motion has to be
// the real one, with his hands where the thing is (the brush in his mouth, the
// spoon in the pan, the hammer on the nail), never a wave in the air near it.
//
// Everything is in his own space: x to his side, y up, z the way he faces, feet
// at 0. A hand is put on a point (`hold`) and the elbow follows (limbs.ts).
// Points on furniture are given in the room's coordinates through `spot`, so
// they stay put when he turns or bends. Measure them, don't guess: the near.cjs
// tool in project files (aucosto/mini-me/clip-test/) lists what's within reach.

import * as THREE from "three";
import type { ActivityKey } from "@/lib/mini-me-routine";

export type ArmPose = {
  /** Swung by angles: forward (negative), out to the side, and the elbow. */
  x: number;
  z: number;
  bend: number;
  /** 1 = the hand is on the point hx, hy, hz and the elbow follows; `out` lifts that elbow to the side. */
  reach: number;
  hx: number;
  hy: number;
  hz: number;
  out: number;
};
/** `point` = toes pointed (kneeling). */
export type LegPose = { x: number; out: number; bend: number; point: number; reach: number; fx: number; fy: number; fz: number };

/** One moment. */
export type Pose = {
  armL: ArmPose;
  armR: ArmPose;
  legL: LegPose;
  legR: LegPose;
  /** Head: nod, turned to the side, tipped to the side. */
  head: number;
  turn: number;
  tilt: number;
  /** Bent forward, and to the side, at the waist. */
  lean: number;
  sway: number;
  /** Turned on his feet from the way he stands there. */
  spin: number;
  lie: number;
  bob: number;
  /** 1 = eyes shut. */
  shut: number;
  /** What's in his hand: the way it points. */
  tx: number;
  ty: number;
  tz: number;
};

/** What he turns round when he bends. */
export const WAIST = [0, 0.8, 0] as const;
/** Where his neck turns, and his mouth and the front of his face at rest (from the art). */
const NECK = new THREE.Vector3(0, 2.42, -0.02);
const MOUTH = new THREE.Vector3(0, 1.88, 0.78);

const arm = (over: Partial<ArmPose> = {}): ArmPose => ({ x: 0, z: 0, bend: 0.22, reach: 0, hx: 0, hy: 1, hz: 0.4, out: 0.2, ...over });
const leg = (over: Partial<LegPose> = {}): LegPose => ({ x: 0, out: 0, bend: 0, point: 0, reach: 0, fx: 0, fy: 0, fz: 0, ...over });
/** A hand on a point. */
const hold = (at: THREE.Vector3 | readonly [number, number, number], out = 0.2): ArmPose => {
  const [hx, hy, hz] = at instanceof THREE.Vector3 ? [at.x, at.y, at.z] : at;
  return arm({ reach: 1, hx, hy, hz, out });
};

const rest = (): Pose => ({
  armL: arm(),
  armR: arm(),
  legL: leg(),
  legR: leg(),
  head: 0,
  turn: 0,
  tilt: 0,
  lean: 0,
  sway: 0,
  spin: 0,
  lie: 0,
  bob: 0,
  shut: 0,
  tx: 0,
  ty: 1,
  tz: 0,
});
export const REST: Pose = rest();

/** Where he stands: his spot on the floor, the way he faces and how high he is. */
export type Stand = { x: number; y: number; z: number; yaw: number; /** How far his mood has his head and back hanging already. */ droop?: number; slouch?: number };

const sin = Math.sin;
const cos = Math.cos;
const clamp = (k: number) => Math.max(0, Math.min(1, k));
export const smooth = (k: number) => {
  const c = clamp(k);
  return c * c * (3 - 2 * c);
};
/** 0, then up to 1 between a and b, back to 0 between c and d. */
const during = (t: number, a: number, b: number, c: number, d: number) => smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));
const mix = (a: THREE.Vector3, b: THREE.Vector3, k: number) => a.clone().lerp(b, k);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Now and then he looks back over his shoulder at you (his desk faces the wall). */
function glance(t: number): number {
  const c = t % 11;
  return -1.05 * during(c, 6, 6.6, 8.4, 9);
}
/** Standing at a counter he's turned a little to the room; every few seconds he looks right at you. */
const aside = (t: number) => -0.15 + 0.75 * glance(t + 4);

/** A point of his face (as it is in the art, looking straight ahead) once he nods, turns and bends. */
function onFace(p: Pose, stand: Stand, x: number, y: number, z: number): THREE.Vector3 {
  const q = v(x, y, z).sub(NECK).applyEuler(new THREE.Euler(p.head + (stand.droop ?? 0), p.turn, p.tilt)).add(NECK);
  return bend(p, stand, q);
}
/** A point of his upper body once he bends at the waist. */
function bend(p: Pose, stand: Stand, q: THREE.Vector3): THREE.Vector3 {
  const waist = v(...WAIST);
  return q.sub(waist).applyEuler(new THREE.Euler(p.lean + (stand.slouch ?? 0), 0, p.sway)).add(waist);
}
const point = (p: Pose, dir: THREE.Vector3) => {
  p.tx = dir.x;
  p.ty = dir.y;
  p.tz = dir.z;
};

/** Sitting on a chair: thighs forward, shins hanging, feet swinging a little. */
function sit(p: Pose, t: number) {
  p.legL = leg({ x: -1.25, bend: 0.72 + 0.06 * sin(t * 0.9), out: 0.04 });
  p.legR = leg({ x: -1.25, bend: 0.72 + 0.06 * sin(t * 0.9 + 1.7), out: 0.04 });
}

/** Drinking: the mug comes up, tips at his lips and goes back down. `s` = which hand (-1 or 1), `up` 0..1, `tip` 0..1. */
function sip(p: Pose, stand: Stand, s: 1 | -1, up: number, tip: number): ArmPose {
  p.head += -0.1 * tip + 0.08 * up;
  const lips = onFace(p, stand, MOUTH.x, MOUTH.y, MOUTH.z);
  const low = bend(p, stand, v(s * 0.34, 1.32, 0.72));
  // The rim meets his lips: the mug's middle is a rim's width out and a little under.
  const high = lips.clone().add(v(0, -0.1 + 0.05 * tip, 0.2));
  const cup = mix(low, high, up);
  point(p, v(0, 1, -0.75 * tip));
  return hold(cup.add(v(s * MUG_GRIP, -0.02, 0.02)), 0.25);
}
/** From the middle of the mug to the hand on its handle. */
export const MUG_GRIP = 0.2;
/** How far up each thing his hand holds it, from the end of the handle. */
export const GRIP = { brushing: 0.12, cooking: 0.12, eating: 0.1 } as const;

function runPose(phase: number, swing: number): Pose {
  const s = sin(phase);
  const c = cos(phase);
  const p = rest();
  // The leg coming forward folds at the knee; the one pushing off is straight.
  p.legL = leg({ x: -swing * s - 0.12, bend: 0.25 + 1.05 * Math.max(0, c) });
  p.legR = leg({ x: swing * s - 0.12, bend: 0.25 + 1.05 * Math.max(0, -c) });
  // Elbows at a right angle, pumping against the legs.
  p.armL = arm({ x: 0.15 + 0.6 * s, bend: 1.45, z: 0.02 });
  p.armR = arm({ x: 0.15 - 0.6 * s, bend: 1.45, z: -0.02 });
  p.lean = 0.12;
  p.head = -0.1;
  p.bob = 0.13 * Math.abs(c);
  return p;
}

export function walkPose(phase: number): Pose {
  const s = sin(phase);
  const c = cos(phase);
  const p = rest();
  p.legL = leg({ x: -0.5 * s, bend: 0.08 + 0.55 * Math.max(0, c) });
  p.legR = leg({ x: 0.5 * s, bend: 0.08 + 0.55 * Math.max(0, -c) });
  p.armL = arm({ x: 0.36 * s, bend: 0.3 + 0.12 * Math.max(0, -s) });
  p.armR = arm({ x: -0.36 * s, bend: 0.3 + 0.12 * Math.max(0, s) });
  p.bob = 0.05 * Math.abs(c);
  return p;
}

/** Up or down stairs: short steps, the knee lifting so his toes clear the next tread. */
export function climbPose(phase: number): Pose {
  const s = sin(phase);
  const p = walkPose(phase);
  p.legL = leg({ x: -0.42 * Math.max(0, s) + 0.12 * Math.max(0, -s), bend: 0.4 * Math.max(0, s) });
  p.legR = leg({ x: -0.42 * Math.max(0, -s) + 0.12 * Math.max(0, s), bend: 0.4 * Math.max(0, -s) });
  p.bob = 0;
  return p;
}

/** Hello: hand up beside his head, the forearm going from side to side. */
export function wavePose(p: Pose, t: number): Pose {
  return { ...p, armR: hold([1.29 + 0.13 * sin(t * 9), 1.98, 0.5], 0.7), head: -0.05, turn: 0, tilt: 0.05, lean: 0, sway: -0.03, tx: 0.1, ty: 1, tz: 0 };
}

/** Hands in his lap (he's stopped what he was doing to look for you). */
export function lapPose(p: Pose): Pose {
  return { ...p, armL: hold([-0.3, 1.06, 0.5], 0.35), armR: hold([0.3, 1.06, 0.5], 0.35), head: 0.05, turn: 0, lean: 0 };
}

/** A hammer blow, 0 raised to 1 on the nail. */
function hammer(c: number): number {
  // Up slowly, down fast, a small bounce off the nail.
  if (c < 0.55) return 1 - smooth(c / 0.55);
  if (c < 0.7) return ((c - 0.55) / 0.15) ** 2;
  return 1 - 0.14 * sin(((c - 0.7) / 0.3) * Math.PI);
}

export function poseFor(key: ActivityKey, t: number, stand: Stand): Pose {
  const p = rest();
  /** A point of the room, from where he stands (turned by `spin`). */
  const spot = (x: number, y: number, z: number) => {
    const yaw = stand.yaw + p.spin;
    const dx = x - stand.x;
    const dz = z - stand.z;
    return v(dx * cos(yaw) - dz * sin(yaw), y - stand.y, dx * sin(yaw) + dz * cos(yaw));
  };
  switch (key) {
    case "brushing": {
      // One side, the other side, over the basin to rinse, a look at the result.
      const c = t % 15;
      const other = during(c, 4.6, 5.2, 9.2, 9.7);
      const over = during(c, 9.7, 10.4, 12, 12.8);
      const done = during(c, 9.4, 9.9, 14.2, 14.8);
      const brush = 1 - done;
      // Half turned to you, so the brushing shows; round to the basin to rinse.
      p.spin = 0.62 * (1 - over) - 0.45 * over;
      p.lean = 0.42 * over;
      const stroke = sin(t * 17) * brush;
      p.head = -0.05 + 0.1 * other + 0.37 * over + 0.012 * stroke;
      p.turn = 0.12 - 0.22 * other + 0.2 * during(c, 12.8, 13.3, 14.2, 14.8);
      p.tilt = 0.05 - 0.13 * other;
      // The bristles on his teeth: along them on one side, small up and down on the other.
      const x = 0.1 - 0.22 * other;
      const tooth = onFace(p, stand, x + 0.075 * stroke * (1 - other), MOUTH.y - 0.01 + 0.05 * stroke * other, MOUTH.z + 0.14 - Math.abs(x) * 0.12);
      const along = v(-0.94, 0.16 + 0.1 * other, -0.3).normalize();
      const at = tooth.addScaledVector(along, GRIP.brushing - 0.52);
      const away = bend(p, stand, v(0.62, 1.42, 0.55));
      p.armR = hold(mix(at, away, done), 0.75 - 0.4 * done);
      point(p, mix(along, v(-0.1, 1, 0.25), done));
      // The other hand rests on the edge of the counter.
      p.armL = hold(spot(-1.16, 1.4, -0.5), 0.35);
      break;
    }
    case "cooking": {
      // Stirring the pan, a hand on his hip; now and then a taste off the spoon.
      const c = t % 13;
      const taste = during(c, 8.2, 9, 10.6, 11.4);
      // Barely bent over it: his head would hide the pan.
      p.lean = 0.03 * (1 - taste);
      p.head = 0.12 * (1 - taste) + 0.05;
      p.turn = 0.02 * (1 - taste) + aside(t) * taste * 0.6;
      const pan = spot(2.93, 1.47, -3.76);
      const a = t * 3.6;
      const tip = pan.add(v(0.12 * cos(a), 0, 0.12 * sin(a)));
      const stir = v(-0.48, -0.66, 0.5).normalize();
      const lips = onFace(p, stand, 0.04, MOUTH.y - 0.02, MOUTH.z + 0.08);
      const lift = v(-0.85, 0.36, -0.18).normalize();
      const dir = mix(stir, lift, taste).normalize();
      p.armR = hold(mix(tip, lips, taste).addScaledVector(dir, GRIP.cooking - 0.84), 0.35 + 0.2 * taste);
      point(p, dir);
      p.armL = hold([-0.74, 1.1, 0.14], 1.1);
      p.sway = 0.02 * sin(a) * (1 - taste);
      break;
    }
    case "brewing":
    case "coffee": {
      // Presses the button, waits, then a sip, and another.
      const c = t % 14;
      const press = during(c, 0.5, 1.2, 1.8, 2.5);
      const button = key === "brewing" ? spot(1.86, 1.86, -3.72) : spot(3.55, 1.56, -3.4);
      const one = during(c, 5, 5.8, 7.6, 8.4);
      const two = during(c, 10, 10.8, 12.2, 13);
      const up = Math.max(one, two);
      const tip = Math.max(during(c, 5.8, 6.3, 7, 7.6), during(c, 10.8, 11.2, 11.8, 12.2));
      p.lean = 0.2 * press;
      p.head = 0.1 * press + 0.04;
      p.turn = 0.3 * press + aside(t + 3) * (1 - press) * (1 - up);
      p.armL = sip(p, stand, -1, up, tip);
      const idle = bend(p, stand, v(0.72, 0.98, 0.2));
      p.armR = hold(mix(idle, button, press), 0.25);
      break;
    }
    case "dishes": {
      // A plate held up over the sink, the sponge going round it; every few seconds the plate turns over to rinse.
      const c = t % 9;
      const rinse = during(c, 6.2, 6.8, 8, 8.6);
      p.lean = 0.16 + 0.08 * rinse;
      p.head = 0.2;
      p.turn = -0.12 - 0.5 * glance(t + 5);
      const plate = v(-0.08, 1.46 - 0.04 * rinse, 1.02);
      p.armL = hold(plate.clone().add(v(-0.3, -0.06, -0.06)), 0.4);
      const a = t * 7;
      const wipe = plate.clone().add(v(0.03 + 0.1 * cos(a), 0.05 + 0.1 * sin(a), -0.17 + 0.05 * sin(a)));
      p.armR = hold(mix(wipe, v(0.44, 1.42, 0.86), rinse), 0.5);
      // Tipped back so its face is to him; flat out under the tap to rinse.
      point(p, mix(v(0, 0.62, -0.78), v(0.1, 0.95, 0.3), rinse));
      break;
    }
    case "eating": {
      // Down to the plate, a small push to load the fork, up to his mouth, then he chews.
      sit(p, t);
      const c = t % 4.6;
      const up = during(c, 1.1, 1.8, 2.3, 3);
      const chew = c > 2.3 || c < 0.6 ? 1 : 0;
      p.lean = 0.14 + 0.05 * up;
      p.head = 0.16 + 0.04 * (1 - up) + 0.022 * chew * sin(t * 11);
      p.turn = 0.04 + 0.5 * glance(t + 2);
      const plate = spot(-1.42, 1.44, -2.62).add(v(0.05, 0, 0.05 * during(c, 0.5, 0.8, 0.9, 1.1)));
      const lips = onFace(p, stand, 0.02, MOUTH.y, MOUTH.z + 0.06);
      const dir = mix(v(-0.42, -0.62, 0.66).normalize(), v(-0.88, 0.22, -0.36).normalize(), up).normalize();
      p.armR = hold(mix(plate, lips, up).addScaledVector(dir, GRIP.eating - 0.56), 0.35 + 0.25 * up);
      point(p, dir);
      p.armL = hold([-0.42, 1.44, 0.74], 0.45);
      break;
    }
    case "relaxing": // sunk back into the sofa, hands in his lap, a slow look about
      p.legL = leg({ x: -1.34, bend: 0.22, out: 0.06 });
      p.legR = leg({ x: -1.34, bend: 0.22 + 0.1 * sin(t * 1.4), out: 0.06 });
      p.lean = -0.1 + 0.012 * sin(t * 1.1);
      p.armL = hold([-0.3, 1.1, 0.46], 0.4);
      p.armR = hold([0.24, 1.14, 0.5], 0.4);
      p.head = 0.02 + 0.04 * sin(t * 0.5);
      p.turn = 0.35 * sin(t * 0.32);
      p.shut = during(t % 17, 9, 9.5, 11.5, 12);
      break;
    case "reading": {
      // The book open between his hands; a page goes over now and then, his hand going with it.
      p.legL = leg({ x: -1.38, bend: 0.2, out: 0.05 });
      p.legR = leg({ x: -1.38, bend: 0.2, out: 0.05 });
      p.head = 0.32 + 0.03 * sin(t * 0.35);
      p.turn = 0.06 * sin(t * 1.3);
      p.armL = hold([-0.44, 1.36, 0.8], 0.3);
      const page = pageTurn(t);
      const over = sin(Math.PI * page);
      p.armR = hold([0.44 - 0.5 * over, 1.36 + 0.14 * over, 0.8 - 0.06 * over], 0.3 + 0.2 * over);
      break;
    }
    case "arlo": {
      // On his knees beside Arlo, long strokes down his back.
      p.legL = leg({ x: -0.32, bend: 1.78, out: 0.06, point: 1.35 });
      p.legR = leg({ x: -0.32, bend: 1.78, out: 0.06, point: 1.35 });
      const c = (t * 0.55) % 1;
      const stroke = c < 0.65 ? smooth(c / 0.65) : 1 - smooth((c - 0.65) / 0.35);
      const lift = c < 0.65 ? 0 : sin(((c - 0.65) / 0.35) * Math.PI) * 0.12;
      p.lean = 0.42 - 0.08 * stroke;
      p.head = 0.05;
      p.turn = -0.08;
      // From between his shoulders to his hips, clear of the tail.
      const back = mix(spot(2.86, 1.17, 2.73), spot(2.64, 1.06, 2.64), stroke);
      p.armL = hold(back.add(v(0, lift, 0)), 0.3);
      p.armR = hold([0.4, 0.94, 0.42], 0.35);
      break;
    }
    case "meditating": {
      // Cross-legged, hands on his knees, eyes shut; he rises a little on each breath in.
      const breath = sin(t * 0.9);
      p.legL = leg({ x: -1.4, reach: 1, fx: 0.2, fy: 0.62, fz: 0.42 });
      p.legR = leg({ x: -1.4, reach: 1, fx: -0.2, fy: 0.62, fz: 0.68 });
      p.armL = hold([-0.66, 1.0 + 0.012 * breath, 0.42], 0.35);
      p.armR = hold([0.66, 1.0 + 0.012 * breath, 0.42], 0.35);
      p.lean = -0.015 * breath;
      p.head = 0.06 - 0.03 * breath;
      p.shut = 1;
      break;
    }
    case "stretching": {
      // Reach for the ceiling, over to each side, then down to his toes.
      const c = t % 14;
      const down = during(c, 8.6, 10, 12, 13.2);
      const wave = c < 8.6 ? sin((c / 8.6) * Math.PI * 4) * (1 - smooth((c - 7.8) / 0.8)) : 0;
      p.sway = 0.24 * wave;
      p.lean = -0.04 + 1.0 * down;
      p.head = -0.12 + 0.3 * down;
      // Up past the sides of his head, then hanging toward his shoes.
      const hand = (s: 1 | -1) => mix(bend(p, stand, v(s * 1.33, 2.2 + 0.1 * s * wave, 0.22)), v(s * 0.34, 0.5 + 0.03 * sin(t * 3), 0.92), down);
      p.armL = hold(hand(-1), 0.6 - 0.4 * down);
      p.armR = hold(hand(1), 0.6 - 0.4 * down);
      p.legL = leg({ bend: 0.1 * down, x: -0.05 * down });
      p.legR = leg({ bend: 0.1 * down, x: -0.05 * down });
      break;
    }
    case "waving":
      return wavePose(p, t);
    case "working":
    case "office_work": {
      // Typing in bursts, hands on the keys; now and then the mouse.
      sit(p, t);
      const burst = 0.35 + 0.65 * during(t % 5.2, 0.1, 0.4, 3.9, 4.3);
      const mouse = key === "working" ? during(t % 13, 8.6, 9.2, 11.4, 12) : 0;
      const tap = (at: number) => 0.055 * burst * Math.max(0, sin(at));
      p.lean = 0.1;
      p.head = 0.08 + 0.02 * sin(t * 0.5);
      p.turn = glance(t);
      const keys = v(-0.2 + 0.03 * sin(t * 1.9), 1.44 + tap(t * 15), 0.8);
      p.armL = hold(mix(keys, v(-0.62 + 0.03 * sin(t * 2.3), 1.44, 0.8 + 0.03 * sin(t * 3.1)), mouse), 0.45);
      p.armR = hold([0.2 + 0.03 * sin(t * 2.3 + 1), 1.44 + tap(t * 15 + 2.4) * (1 - mouse), 0.8], 0.45);
      break;
    }
    case "printing": {
      // Bends in to watch the nozzle, hands on his knees, then taps the screen.
      const c = t % 10;
      const tap = during(c, 6.6, 7.3, 8.6, 9.3);
      const look = during(c, 0.4, 1.2, 5.6, 6.4);
      p.lean = 0.08 + 0.2 * look + 0.2 * tap;
      p.head = 0.02 + 0.12 * tap;
      p.turn = 0.05 * sin(t * 1.1) * look - 0.2 * tap;
      const idle = v(-0.56, 0.86, 0.36);
      const screen = v(-0.32, 1.14, 0.88 + 0.05 * Math.max(0, sin(t * 7)));
      p.armL = hold(mix(idle, screen, tap), 0.35);
      p.armR = hold([0.56, 0.86, 0.36], 0.35);
      break;
    }
    case "woodworking": {
      // Four swings at the nail, then a look at how it's going in.
      const c = t % 6;
      const at = c < 4.4 ? hammer((c / 1.1) % 1) : 1 - 0.5 * during(c, 4.4, 4.8, 5.4, 6);
      // Turned a little to the room, so the hammer shows past his shoulder.
      p.spin = -0.35;
      p.lean = 0.2 + 0.05 * at;
      p.head = 0.2;
      p.turn = 0.35;
      const nail = spot(1.89, 1.42, -3.77);
      // The handle swings from up over his shoulder to flat over the nail.
      const angle = (1 - at) * 1.15;
      const flat = v(nail.x - 0.78, 0, nail.z - 0.45).normalize();
      const dir = flat.clone().multiplyScalar(cos(angle)).add(v(0, sin(angle), 0));
      const low = nail.clone().add(v(0, 0.24, 0)).addScaledVector(flat, -0.52);
      const high = v(1.3, 1.98, 0.7);
      p.armR = hold(mix(high, low, at), 0.3);
      point(p, dir);
      p.armL = hold([-0.12, 1.42, 0.92], 0.35);
      break;
    }
    case "tinkering": {
      // One hand steadies the drone, the other turns a screwdriver in it.
      p.spin = -0.35;
      p.lean = 0.24;
      p.head = 0.2 + 0.02 * sin(t * 0.8);
      p.turn = 0.2 + 0.02 * sin(t);
      const lift = during(t % 7, 5.2, 5.6, 6.3, 6.8);
      const screw = spot(2.62, 1.47 + 0.14 * lift, -3.7);
      const dir = v(-0.42, -0.72, 0.5).normalize();
      p.armR = hold(screw.addScaledVector(dir, -0.36).add(v(0.012 * sin(t * 9), 0, 0)), 0.55);
      point(p, dir);
      p.armL = hold(spot(2.98, 1.48, -3.5), 0.4);
      break;
    }
    case "dressing": {
      // Two shirts on hangers: he holds up one, then the other, and can't quite decide.
      const pick = sin(t * 0.75);
      const l = smooth(0.5 - pick * 1.2);
      const r = smooth(0.5 + pick * 1.2);
      p.armL = hold([-0.86, 1.5 + 0.34 * l, 0.62 + 0.1 * l], 0.5);
      p.armR = hold([0.86, 1.5 + 0.34 * r, 0.62 + 0.1 * r], 0.5);
      p.head = 0.12;
      p.turn = 0.5 * (r - l);
      p.tilt = 0.08 * (l - r);
      p.sway = 0.03 * (l - r);
      break;
    }
    case "showering":
      p.armL = p.armR = arm({ x: -0.3 });
      break;
    case "sleeping":
      p.armL = arm({ bend: 0.05 });
      p.armR = arm({ bend: 0.05 });
      p.lie = 1;
      p.head = 0.3; // chin tucked toward the covers, face to the room
      break;
    case "whiteboard": {
      // The board is on his left: the pen goes along in lines, then he steps back a little to look.
      const c = t % 9;
      const look = during(c, 6.4, 7, 8.4, 9);
      const line = (c % 3.2) / 3.2;
      p.turn = -0.95 + 0.15 * look;
      p.sway = 0.05 * (1 - look);
      const write = spot(-4.02, 1.74 - 0.07 * Math.floor(c / 3.2) + 0.03 * sin(t * 13), 1.22 + 0.5 * line);
      p.armL = hold(mix(write, v(-0.62, 1.2, 0.5), look), 0.4);
      point(p, mix(v(-0.8, 0.55, 0.05), v(-0.2, 0.9, 0.4), look));
      p.armR = look > 0 ? hold(mix(v(0.76, 0.95, 0.1), v(0.74, 1.1, 0.14), look), 0.4 + 0.7 * look) : hold([0.76, 0.95, 0.1], 0.4);
      break;
    }
    case "meeting": {
      // Hands on the table while he listens, up in front of him while he talks.
      sit(p, t);
      const talk = during(t % 9, 1, 1.6, 6, 6.8);
      const beat = (at: number) => talk * (0.16 + 0.1 * sin(t * 3.1 + at));
      p.lean = 0.08 + 0.04 * talk;
      p.armL = hold([-0.3 - 0.14 * talk, 1.43 + beat(0), 0.78], 0.4);
      p.armR = hold([0.3 + 0.14 * talk, 1.43 + beat(1.4), 0.78], 0.4);
      p.head = 0.04 + 0.05 * (1 - talk) * Math.max(0, sin(t * 4));
      p.turn = 0.3 * sin(t * 0.7);
      break;
    }
    case "driving": {
      // Hands at ten and two, small turns of the wheel.
      p.legL = leg({ x: -1.12, bend: 0.12 });
      p.legR = leg({ x: -1.12, bend: 0.12 + 0.08 * sin(t * 0.9) });
      const wheel = 0.16 * sin(t * 0.7) + 0.05 * sin(t * 2.1);
      const grip = (a: number) => v(0.3 * cos(a), 1.34 + 0.25 * sin(a), 0.92 - 0.13 * sin(a) - 0.06);
      p.armR = hold(grip(0.6 + wheel), 0.4);
      p.armL = hold(grip(Math.PI - 0.6 + wheel), 0.4);
      p.head = 0.02;
      p.turn = 0.12 * sin(t * 0.7) - 0.4 * during(t % 12, 7, 7.4, 8.2, 8.6);
      break;
    }
    case "jogging":
      return runPose(t * 11, 0.75);
    case "walking":
      return walkPose(t * 7.5);
    case "walking_arlo": {
      const step = walkPose(t * 7.5);
      // The leash hand out in front.
      step.armR = hold([0.5, 1.24 + 0.02 * sin(t * 15), 0.62], 0.25);
      return step;
    }
  }
  return p;
}

/** A page going over: 0 lying on the right, 1 on the left (then the next one waits on the right). */
export function pageTurn(t: number): number {
  const c = t % 7.5;
  return smooth((c - 5.6) / 1.1) * (c < 6.75 ? 1 : 0);
}

function mixArm(a: ArmPose, b: ArmPose, k: number): ArmPose {
  const o = mixAll(a, b, k);
  // A hand with nowhere to be yet starts from where it's going, and lets go from where it was.
  if (a.reach < 0.02) [o.hx, o.hy, o.hz] = [b.hx, b.hy, b.hz];
  else if (b.reach < 0.02) [o.hx, o.hy, o.hz] = [a.hx, a.hy, a.hz];
  return o;
}
function mixLeg(a: LegPose, b: LegPose, k: number): LegPose {
  const o = mixAll(a, b, k);
  if (a.reach < 0.02) [o.fx, o.fy, o.fz] = [b.fx, b.fy, b.fz];
  else if (b.reach < 0.02) [o.fx, o.fy, o.fz] = [a.fx, a.fy, a.fz];
  return o;
}
function mixAll<T extends Record<string, number>>(a: T, b: T, k: number): T {
  const o = { ...a };
  for (const key of Object.keys(a) as Array<keyof T>) o[key] = (a[key]! + (b[key]! - a[key]!) * k) as T[keyof T];
  return o;
}

export function lerpPose(a: Pose, b: Pose, k: number): Pose {
  if (k >= 1) return b;
  const { armL, armR, legL, legR, ...from } = a;
  const { armL: bl, armR: br, legL: cl, legR: cr, ...to } = b;
  return { ...mixAll(from, to, k), armL: mixArm(armL, bl, k), armR: mixArm(armR, br, k), legL: mixLeg(legL, cl, k), legR: mixLeg(legR, cr, k) };
}
