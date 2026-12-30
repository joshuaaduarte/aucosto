// Elbows, knees and a waist for Mini Josh (and Ana). Their models come from
// Blender with each arm and leg as one straight piece on a pivot, so a hand
// could never get to a mouth or into a pan. Here each limb becomes two bones
// with a soft joint: the sleeve is a tube drawn along them, and what's at the
// end (cuff and hand, or turn-up and shoe) rides on the lower bone.
//
// A limb is either swung by angles (walking, resting) or its hand is put on a
// point and the elbow works itself out (`reach`). Poses are in poses.ts.

import * as THREE from "three";
import type { ArmPose, LegPose, Pose } from "./poses";
import { WAIST } from "./poses";

/** Lengths from the shoulder to the elbow to the middle of the hand, and from the hip to the knee to the sole. */
const ARM = { upper: 0.38, lower: 0.47, wrist: 0.32, radii: [0.17, 0.175, 0.165, 0.155, 0.15] };
const LEG = { upper: 0.38, lower: 0.46, wrist: 0.28, radii: [0.25, 0.235, 0.22, 0.21, 0.2] };
/** From the knee down to the ankle. */
const ANKLE = 0.3;
/** How far a limb may stretch to get there: he's a toy, a little give reads better than a miss. */
const GIVE = 1.24;

const AROUND = 18;
const CAP = 4;
const ALONG = 18;
const RINGS = CAP + ALONG;

const DOWN = new THREE.Vector3(0, -1, 0);
const dirA = new THREE.Vector3();
const dirB = new THREE.Vector3();
const side = new THREE.Vector3();
const point = new THREE.Vector3();
const spoke = new THREE.Vector3();
const swing = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const basis = new THREE.Matrix4();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();

/** Turn `node` so its own -Y runs along `down` and its +Z leans toward `front`. */
export function aim(node: THREE.Object3D, down: THREE.Vector3, front: THREE.Vector3) {
  ay.copy(down).negate().normalize();
  az.copy(front).addScaledVector(ay, -front.dot(ay));
  if (az.lengthSq() < 1e-6) az.set(ay.y, ay.z, ay.x).addScaledVector(ay, -(ay.y * ay.x + ay.z * ay.y + ay.x * ay.z));
  az.normalize();
  ax.crossVectors(ay, az);
  node.quaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
}

class Limb {
  /** The lower bone: its origin is the elbow or knee, -Y runs to the hand or sole. */
  readonly lower = new THREE.Group();
  /** The middle of the hand, or the sole. */
  readonly end = new THREE.Object3D();
  /** The shoe, turning at the ankle (legs only). */
  readonly foot = new THREE.Group();
  private readonly tube: THREE.BufferGeometry;
  private readonly joint = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  private readonly front = new THREE.Vector3(0, 0, 1);
  private readonly bone: typeof ARM;

  constructor(
    readonly pivot: THREE.Object3D,
    kind: "arm" | "leg",
  ) {
    this.bone = kind === "arm" ? ARM : LEG;
    const { upper, lower, wrist } = this.bone;
    this.tube = new THREE.BufferGeometry();
    const count = (RINGS + 1) * AROUND;
    this.tube.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.tube.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const faces: number[] = [];
    for (let r = 0; r < RINGS; r += 1)
      for (let i = 0; i < AROUND; i += 1) {
        const a = r * AROUND + i;
        const b = r * AROUND + ((i + 1) % AROUND);
        faces.push(a, b, a + AROUND, b, b + AROUND, a + AROUND);
      }
    this.tube.setIndex(faces);
    this.end.position.y = -lower;
    this.lower.add(this.end);
    // The straight sleeve gives way to the soft one; the rest goes on the lower bone, pointing straight down it.
    for (const part of [...pivot.children]) {
      const mesh = part as THREE.Mesh;
      if (mesh.isMesh && /^(arm|leg)/.test(part.name)) {
        mesh.geometry = this.tube;
        mesh.position.set(0, 0, 0);
        mesh.quaternion.identity();
        mesh.scale.setScalar(1);
        mesh.frustumCulled = false;
        continue;
      }
      if (kind === "arm") {
        part.position.set(0, /^cuff/.test(part.name) ? -wrist : -lower, 0);
        part.quaternion.identity();
        this.lower.add(part);
      } else {
        const shoe = /^(shoe|sole|toe)/.test(part.name);
        part.position.y += upper + (shoe ? ANKLE : 0);
        (shoe ? this.foot : this.lower).add(part);
      }
    }
    this.foot.position.y = -ANKLE;
    if (kind === "leg") this.lower.add(this.foot);
    pivot.add(this.lower);
    this.swing(0, 0, 0);
  }

  /** By angles: forward (negative x), out to the side (z), and how far the elbow or knee is bent (forward negative). */
  swing(x: number, z: number, bend: number) {
    swing.setFromEuler(euler.set(x, 0, z));
    dirA.copy(DOWN).applyQuaternion(swing);
    swing.multiply(turn.setFromAxisAngle(side.set(1, 0, 0), bend));
    dirB.copy(DOWN).applyQuaternion(swing);
    this.front.set(0, 0, 1).applyQuaternion(swing);
    this.joint.copy(dirA).multiplyScalar(this.bone.upper);
    this.tip.copy(this.joint).addScaledVector(dirB, this.bone.lower);
    this.draw();
  }

  /** Put the hand on a point (from the shoulder), the elbow toward `out`. `share` = how much of the way from where it was. */
  reach(to: THREE.Vector3, out: THREE.Vector3, share: number, front?: THREE.Vector3) {
    point.copy(this.tip).lerp(to, share);
    let { upper, lower } = this.bone;
    const far = Math.max(0.12, point.length());
    const give = Math.min(GIVE, Math.max(1, far / ((upper + lower) * 0.985)));
    upper *= give;
    lower *= give;
    const reach = Math.min(far, (upper + lower) * 0.985);
    point.setLength(reach);
    dirA.copy(point).normalize();
    // The way the elbow points, square to the line from shoulder to hand.
    side.copy(this.joint).lerp(spoke.copy(out).setLength(this.bone.upper), share);
    side.addScaledVector(dirA, -side.dot(dirA));
    if (side.lengthSq() < 1e-6) side.set(0, 0, -1);
    side.normalize();
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    const off = Math.sqrt(Math.max(0, upper * upper - along * along));
    this.joint.copy(dirA).multiplyScalar(along).addScaledVector(side, off);
    this.tip.copy(point);
    if (front) this.front.lerp(front, share);
    this.draw();
  }

  /** Where the middle of the hand is, from the shoulder. */
  get hand(): THREE.Vector3 {
    return this.tip;
  }

  private draw() {
    const { radii, lower, wrist } = this.bone;
    dirB.copy(this.tip).sub(this.joint);
    const low = dirB.length();
    dirB.divideScalar(low);
    const up = this.joint.length();
    dirA.copy(this.joint).divideScalar(up);
    this.lower.position.copy(this.joint).addScaledVector(dirB, low - lower);
    aim(this.lower, dirB, this.front);
    // The sleeve: down one bone, round a soft corner, down the other to the cuff.
    const shin = low - (lower - wrist);
    const soft = Math.min(0.2, up * 0.6, shin * 0.7);
    const legs = [up - soft, soft * 2, shin - soft] as const;
    const total = legs[0] + legs[1] + legs[2];
    const pos = this.tube.attributes.position as THREE.BufferAttribute;
    const nor = this.tube.attributes.normal as THREE.BufferAttribute;
    for (let r = 0; r <= RINGS; r += 1) {
      const capped = r < CAP;
      const u = capped ? 0 : (r - CAP) / ALONG;
      const s = u * total;
      if (s <= legs[0]) {
        point.copy(dirA).multiplyScalar(s);
        side.copy(dirA);
      } else if (s < legs[0] + legs[1]) {
        const k = (s - legs[0]) / legs[1];
        // A curve from one bone to the other with the joint as its corner.
        point.copy(this.joint).addScaledVector(dirA, -soft * (1 - k) * (1 - k)).addScaledVector(dirB, soft * k * k);
        side.copy(dirA).multiplyScalar(1 - k).addScaledVector(dirB, k).normalize();
      } else {
        point.copy(this.joint).addScaledVector(dirB, s - legs[0] - legs[1] + soft);
        side.copy(dirB);
      }
      const at = u * (radii.length - 1);
      const i0 = Math.min(radii.length - 2, Math.floor(at));
      let radius = radii[i0]! + (radii[i0 + 1]! - radii[i0]!) * (at - i0);
      // A round end inside the shoulder.
      const lat = capped ? (Math.PI / 2) * (1 - r / CAP) : 0;
      if (capped) {
        point.addScaledVector(side, -radius * Math.sin(lat));
        radius *= Math.max(0.02, Math.cos(lat));
      }
      swing.setFromUnitVectors(DOWN, side);
      for (let i = 0; i < AROUND; i += 1) {
        const a = (i / AROUND) * Math.PI * 2;
        spoke.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(swing);
        const n = r * AROUND + i;
        pos.setXYZ(n, point.x + spoke.x * radius, point.y + spoke.y * radius, point.z + spoke.z * radius);
        if (capped) spoke.multiplyScalar(Math.cos(lat)).addScaledVector(side, -Math.sin(lat));
        nor.setXYZ(n, spoke.x, spoke.y, spoke.z);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }

  dispose() {
    this.tube.dispose();
  }
}

const target = new THREE.Vector3();
const out = new THREE.Vector3();
const toes = new THREE.Vector3();
const bent = new THREE.Quaternion();
const waist = new THREE.Vector3(...WAIST);

/** One person's joints. Make it before their surfaces are dressed (the cloth is measured on the straight limb). */
export class Rig {
  readonly armL: Limb | null;
  readonly armR: Limb | null;
  private readonly legL: Limb | null;
  private readonly legR: Limb | null;
  private readonly body: THREE.Object3D | null;
  /** How far his mood bends him already. */
  readonly slouch: number;

  constructor(root: THREE.Object3D) {
    const find = (name: string) => root.getObjectByName(name);
    const limb = (name: string, kind: "arm" | "leg") => {
      const pivot = find(name);
      return pivot ? new Limb(pivot, kind) : null;
    };
    this.armL = limb("arm_l_pivot", "arm");
    this.armR = limb("arm_r_pivot", "arm");
    this.legL = limb("leg_l_pivot", "leg");
    this.legR = limb("leg_r_pivot", "leg");
    this.body = find("body") ?? null;
    this.slouch = this.body?.rotation.x ?? 0;
  }

  /** Put arms, legs and waist where the pose has them. The head is the caller's. */
  pose(p: Pose) {
    if (this.body) {
      // Bending at the waist: the upper body turns round the belt, the legs stay.
      this.body.rotation.set(p.lean + this.slouch, 0, p.sway);
      this.body.position.copy(waist).sub(target.copy(waist).applyQuaternion(this.body.quaternion));
      bent.copy(this.body.quaternion).invert();
    }
    this.arm(this.armL, p.armL, -1);
    this.arm(this.armR, p.armR, 1);
    this.leg(this.legL, p.legL, -1);
    this.leg(this.legR, p.legR, 1);
  }

  private arm(limb: Limb | null, a: ArmPose, s: 1 | -1) {
    if (!limb) return;
    // At rest an arm hangs a little out from his side.
    limb.swing(a.x, a.z + s * 0.2, -a.bend);
    if (a.reach <= 0.001) return;
    target.set(a.hx, a.hy, a.hz).sub(waist).applyQuaternion(bent).add(waist).sub(limb.pivot.position);
    // Elbows hang down and back; `out` lifts them to the side.
    out.set(s * (0.25 + a.out), -1 + a.out * 0.8, -0.45);
    limb.reach(target, out, a.reach);
  }

  private leg(limb: Limb | null, l: LegPose, s: 1 | -1) {
    if (!limb) return;
    limb.foot.rotation.x = l.point;
    limb.swing(l.x, s * l.out, l.bend);
    if (l.reach <= 0.001) return;
    target.set(l.fx, l.fy, l.fz).sub(limb.pivot.position);
    out.set(s, 0.35, 0.5);
    limb.reach(target, out, l.reach, toes.set(-s * 0.2, 0.3, 1));
  }

  dispose() {
    for (const limb of [this.armL, this.armR, this.legL, this.legR]) limb?.dispose();
  }
}
