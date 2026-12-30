// Small things made in code for Mini Josh's room: what he holds for a job
// (toothbrush and foam, spoon, mug, fork, plate and sponge, pen, screwdriver,
// two shirts, Arlo's leash), and the thought bubble with a phone in it that he
// has while you're off scrolling without him.

import * as THREE from "three";
import type { ActivityKey } from "@/lib/mini-me-routine";
import { aim, type Rig } from "./limbs";
import { GRIP, MUG_GRIP, pageTurn, smooth, type Pose } from "./poses";

const paint = (color: string, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });

function stick(length: number, radius: number, color: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length - radius * 2, 4, 10), paint(color));
  mesh.position.y = length / 2;
  mesh.castShadow = true;
  return mesh;
}

const block = (w: number, h: number, d: number, color: string, y = 0, roughness = 0.6) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(color, roughness));
  mesh.position.y = y;
  mesh.castShadow = true;
  return mesh;
};
const ball = (r: number, color: string, at: [number, number, number], roughness = 0.6) => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), paint(color, roughness));
  mesh.position.set(...at);
  return mesh;
};

function mug() {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.28, 24), paint("#E8644A", 0.4));
  cup.castShadow = true;
  const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.01, 24), paint("#4A2E1F", 0.3));
  coffee.position.y = 0.142;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 18), paint("#E8644A", 0.4));
  handle.position.set(0.17, 0, 0);
  g.add(cup, coffee, handle);
  return g;
}

/** A shirt on a hanger; the hook is at the origin and it hangs down. */
function shirt(color: string, trim: string) {
  const g = new THREE.Group();
  const cut = new THREE.Shape();
  const half: Array<[number, number]> = [[0.09, -0.16], [0.2, -0.19], [0.44, -0.36], [0.34, -0.52], [0.25, -0.45], [0.26, -0.92]];
  cut.moveTo(0, -0.2);
  for (const [x, y] of half) cut.lineTo(x, y);
  for (const [x, y] of [...half].reverse()) cut.lineTo(-x, y);
  cut.closePath();
  const cloth = new THREE.Mesh(new THREE.ExtrudeGeometry(cut, { depth: 0.06, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 3 }), paint(color, 0.9));
  cloth.position.z = -0.03;
  cloth.castShadow = true;
  const hem = block(0.55, 0.05, 0.13, trim, -0.91, 0.9);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 16, Math.PI * 1.4), paint("#C3C8CE", 0.35));
  hook.position.y = -0.03;
  const neck = stick(0.14, 0.012, "#C3C8CE");
  neck.position.y = -0.13;
  g.add(cloth, hem, hook, neck);
  return g;
}

const DOWN = new THREE.Vector3();
const FRONT = new THREE.Vector3();
const HAND = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);

/**
 * What he holds. Each thing stands on its handle's end (y = 0) and points up;
 * the pose says which way it points (tx, ty, tz) and it's put in the hand that
 * has it, so it can't drift away from him.
 */
export class HandTools {
  private readonly byKey: Partial<Record<ActivityKey, THREE.Object3D[]>>;
  private readonly foam = new THREE.Group();
  private readonly bite = ball(0.055, "#E8894A", [0, 0.53, 0.03]);
  private readonly page: THREE.Object3D;
  private readonly leash: THREE.Mesh;

  constructor(
    private readonly josh: THREE.Object3D,
    head: THREE.Object3D,
    private readonly rig: Rig,
    private readonly book: THREE.Object3D | undefined,
    private readonly hammer: THREE.Object3D | undefined,
  ) {
    const brush = new THREE.Group();
    const bristles = block(0.07, 0.17, 0.1, "#FFFFFF", 0.52);
    bristles.position.z = -0.075;
    const paste = block(0.06, 0.12, 0.03, "#9FE0D0", 0.52);
    paste.position.z = -0.13;
    brush.add(stick(0.62, 0.042, "#5BB5C9"), bristles, paste);
    // Foam at his lips.
    for (const [x, y, z, r] of [[-0.13, 1.86, 0.74, 0.06], [-0.05, 1.83, 0.77, 0.07], [0.05, 1.84, 0.77, 0.065], [0.13, 1.87, 0.74, 0.055], [0.01, 1.79, 0.76, 0.05]] as const)
      this.foam.add(ball(r, "#FFFFFF", [x - head.position.x, y - head.position.y, z - head.position.z], 0.9));
    head.add(this.foam);

    const spoon = new THREE.Group();
    const bowl = ball(0.11, "#C99A62", [0, 0.76, 0]);
    bowl.scale.set(1, 1.35, 0.5);
    spoon.add(stick(0.72, 0.04, "#C99A62"), bowl);

    const fork = new THREE.Group();
    fork.add(stick(0.42, 0.024, "#C3C8CE"));
    for (const x of [-0.045, 0, 0.045]) {
      const tine = stick(0.16, 0.012, "#C3C8CE");
      tine.position.set(x, 0.48, 0);
      fork.add(tine);
    }
    fork.add(block(0.115, 0.05, 0.02, "#C3C8CE", 0.41), this.bite);

    // A plate lying flat (its face up), and a sponge with suds.
    const plate = new THREE.Group();
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.2, 0.05, 32), paint("#F7F4EC", 0.25));
    dish.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.014, 8, 36), paint("#5BB5C9", 0.4));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.026;
    plate.add(dish, ring);
    const sponge = new THREE.Group();
    sponge.add(block(0.24, 0.09, 0.16, "#F6D04D", 0, 0.95), block(0.24, 0.03, 0.16, "#5D9A5B", 0.06, 0.95));
    for (const at of [[0.1, -0.05, 0.05], [-0.09, -0.05, -0.05], [0.02, -0.06, 0.08], [-0.05, -0.05, 0.06]] as const) sponge.add(ball(0.045, "#FFFFFF", [...at], 0.9));

    const pen = new THREE.Group();
    const nib = stick(0.08, 0.02, "#2B2A33");
    nib.position.y = 0.38;
    pen.add(stick(0.38, 0.042, "#E8644A"), nib);

    const driver = new THREE.Group();
    const shaft = stick(0.3, 0.016, "#C3C8CE");
    shaft.position.y = 0.32;
    driver.add(stick(0.22, 0.05, "#F2B33D"), shaft);

    this.byKey = {
      brushing: [brush],
      cooking: [spoon],
      brewing: [mug()],
      coffee: [mug()],
      eating: [fork],
      dishes: [plate, sponge],
      whiteboard: [pen],
      tinkering: [driver],
      dressing: [shirt("#6F93C4", "#F1EEE8"), shirt("#E8644A", "#F4EEDC")],
      ...(hammer ? { woodworking: [hammer] } : {}),
      ...(book ? { reading: [book] } : {}),
    };
    for (const [key, things] of Object.entries(this.byKey)) for (const thing of things) thing.name ||= `prop_${key}`;
    // The hammer comes from the art, hung on the arm: here his hand carries it like everything else.
    for (const things of Object.values(this.byKey)) for (const thing of things) if (thing !== book) josh.add(thing);

    // One loose page that goes over, hinged on the book's spine.
    this.page = new THREE.Group();
    const leaf = block(0.42, 0.56, 0.008, "#FBF7EA", 0, 0.9);
    leaf.position.set(0.21, 0, 0);
    this.page.position.z = 0.075;
    this.page.add(leaf);
    book?.add(this.page);

    // Arlo's leash, drawn each frame from hand to collar.
    this.leash = new THREE.Mesh(new THREE.BufferGeometry(), paint("#C8503C", 0.7));
    const at = new THREE.BufferAttribute(new Float32Array(LEASH * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const faces: number[] = [];
    for (let r = 0; r < LEASH - 1; r += 1)
      for (let i = 0; i < 4; i += 1) {
        const [a, b] = [r * 4 + i, r * 4 + ((i + 1) % 4)];
        faces.push(a, a + 4, b, b, a + 4, b + 4);
      }
    this.leash.geometry.setAttribute("position", at);
    this.leash.geometry.setIndex(faces);
    this.leash.frustumCulled = false;
    this.leash.visible = false;
    this.leash.raycast = () => {};
    josh.add(this.leash);
  }

  /** Only what goes with this one shows. */
  show(key: ActivityKey | null) {
    for (const [k, things] of Object.entries(this.byKey)) for (const thing of things) thing.visible = k === key;
    this.foam.visible = key === "brushing";
    this.leash.visible = key === "walking_arlo";
  }

  /** Put them in his hands. `t` = seconds into it, `collar` = where Arlo's collar is (his space). */
  place(key: ActivityKey, p: Pose, t: number, collar?: THREE.Vector3) {
    const things = this.byKey[key];
    if (!things?.[0]?.visible && key !== "walking_arlo") return;
    const [first, second] = things ?? [];
    // Not in a hand that's still on its way up from his side.
    if (key !== "reading") for (const thing of things ?? []) thing.scale.setScalar(Math.max(p.armL.reach, p.armR.reach) > 0.75 ? 1 : 0.001);
    DOWN.set(-p.tx, -p.ty, -p.tz);
    const left = () => this.hand(this.rig.armL);
    const right = () => this.hand(this.rig.armR);
    switch (key) {
      case "brushing": {
        this.along(first!, right(), GRIP.brushing, FORWARD);
        // It builds up while he brushes and is gone after the rinse.
        const c = t % 15;
        const k = c < 9.6 ? 0.25 + 0.75 * smooth(c / 5) : c < 11.4 ? 1 - smooth((c - 10.6) / 0.8) : 0;
        this.foam.visible = k > 0.02;
        for (const bubble of this.foam.children) bubble.scale.setScalar(Math.max(0.01, k));
        break;
      }
      case "cooking":
        this.along(first!, right(), GRIP.cooking, FORWARD);
        break;
      case "eating": {
        this.along(first!, right(), GRIP.eating, FRONT.set(0, 1, 0));
        const c = t % 4.6;
        this.bite.visible = c > 1 && c < 2.25;
        break;
      }
      case "whiteboard":
        this.along(first!, left(), 0.1, FORWARD);
        break;
      case "tinkering":
        this.along(first!, right(), 0.1, FORWARD);
        first!.rotateY(Math.sin(t * 5) * 1.2);
        break;
      case "brewing":
      case "coffee":
        // Held by the handle.
        this.along(first!, left(), 0, FRONT.set(0, 0, -1));
        first!.position.x += MUG_GRIP;
        first!.position.y += 0.02;
        first!.position.z -= 0.02;
        break;
      case "dishes":
        this.along(first!, left(), 0, FORWARD);
        first!.position.add(HAND.set(0.3, 0.06, 0.06));
        this.along(second!, right(), -0.02, FORWARD);
        // The sponge's wet side is against the plate.
        second!.position.addScaledVector(DOWN, 0.1);
        break;
      case "dressing":
        for (const [thing, hand] of [[first!, left()], [second!, right()]] as const) {
          thing.position.copy(hand).add(FRONT.set(0, -0.04, 0.1));
          thing.rotation.set(0, 0, 0.05 * Math.sin(t * 2.1 + (thing === first ? 0 : 1.6)));
        }
        break;
      case "woodworking":
        // The art's hammer hangs from its handle and strikes with its front.
        first!.position.copy(right());
        aim(first!, HAND.set(p.tx, p.ty, p.tz), FRONT.set(p.tx * p.ty, -Math.hypot(p.tx, p.tz), p.tz * p.ty));
        break;
      case "reading": {
        // Between his hands, tipped so the pages face him.
        const open = pageTurn(t);
        first!.position.set(0, 1.45, 0.92);
        first!.rotation.set(BOOK_TILT, Math.PI, 0);
        this.page.rotation.y = -(0.2 + open * (Math.PI - 0.4));
        this.page.visible = open > 0 && open < 1;
        break;
      }
      case "walking_arlo":
        if (collar) this.drawLeash(right(), collar);
        break;
    }
  }

  private hand(limb: Rig["armR"]): THREE.Vector3 {
    const at = new THREE.Vector3();
    if (!limb) return at;
    this.josh.updateWorldMatrix(true, true);
    return this.josh.worldToLocal(limb.end.getWorldPosition(at));
  }
  /** Pointing the way the pose says, held `grip` up its handle. */
  private along(tool: THREE.Object3D, hand: THREE.Vector3, grip: number, front: THREE.Vector3) {
    DOWN.normalize();
    tool.position.copy(hand).addScaledVector(DOWN, grip);
    aim(tool, DOWN, front);
  }
  private drawLeash(from: THREE.Vector3, to: THREE.Vector3) {
    const at = this.leash.geometry.attributes.position as THREE.BufferAttribute;
    for (let r = 0; r < LEASH; r += 1) {
      const k = r / (LEASH - 1);
      HAND.copy(from).lerp(to, k);
      HAND.y -= 0.3 * 4 * k * (1 - k) * 0.7;
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        at.setXYZ(r * 4 + i, HAND.x + 0.025 * Math.cos(a), HAND.y + 0.025 * Math.sin(a), HAND.z);
      }
    }
    at.needsUpdate = true;
    this.leash.geometry.computeVertexNormals();
  }
}
const LEASH = 14;
const BOOK_TILT = 0.75;

/** A round of paper with a phone on it, two small rounds leading down to his head. */
function drawBubble(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d");
  if (x) {
    x.fillStyle = "#FFFFFF";
    const round = (cx: number, cy: number, r: number) => {
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    };
    x.shadowColor = "rgba(40, 30, 20, 0.5)";
    x.shadowBlur = 14;
    x.shadowOffsetY = 4;
    round(52, 226, 11);
    round(78, 196, 17);
    // One cloud: drawn as one path so its shadow doesn't fall on itself.
    x.beginPath();
    for (const [cx, cy, r] of [[92, 112, 50], [142, 78, 52], [186, 118, 46], [138, 142, 50]] as const) {
      x.moveTo(cx + r, cy);
      x.arc(cx, cy, r, 0, Math.PI * 2);
    }
    x.fill();
    x.shadowColor = "transparent";
    // The phone: a dark slab, a lit screen, a feed going by.
    x.save();
    x.translate(138, 110);
    x.rotate(0.16);
    const slab = (w: number, h: number, r: number, fill: string, dy = 0) => {
      x.fillStyle = fill;
      x.beginPath();
      x.roundRect(-w / 2, -h / 2 + dy, w, h, r);
      x.fill();
    };
    slab(62, 104, 13, "#2B2A33");
    slab(52, 88, 7, "#BFE0F7");
    slab(42, 30, 5, "#F2A7B8", -22);
    slab(42, 6, 3, "#FFFFFF", 2);
    slab(30, 6, 3, "#FFFFFF", 13);
    slab(42, 20, 5, "#F6D37A", 31);
    x.restore();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class ThoughtBubble {
  sprite: THREE.Sprite;
  private texture = drawBubble();
  private size = 0;
  constructor() {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    // Its little tail end sits at the anchor, so it grows out of his head.
    this.sprite.center.set(0.16, 0.08);
    this.sprite.renderOrder = 6;
    this.sprite.raycast = () => {};
    this.sprite.visible = false;
  }
  /** `show` 0 hidden to 1 full size; `at` is where he stands. */
  frame(show: number, at: THREE.Vector3, ms: number) {
    this.size += (show - this.size) * 0.14;
    this.sprite.visible = this.size > 0.03;
    this.sprite.position.set(at.x + 0.75, at.y + 3.15 + 0.05 * Math.sin(ms / 700), at.z - 0.75);
    this.sprite.scale.setScalar(1.9 * this.size);
  }
  dispose() {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}
