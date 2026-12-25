// Small things made in code for Mini Josh's room: what he holds in his right
// hand for a job (toothbrush, wooden spoon, mug, fork), and the thought bubble
// with a phone in it that he has while you're off scrolling without him.

import * as THREE from "three";

const paint = (color: string, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });

function stick(length: number, radius: number, color: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length - radius * 2, 4, 10), paint(color));
  mesh.position.y = length / 2;
  mesh.castShadow = true;
  return mesh;
}

/** Each tool stands on its handle's end (y = 0) and points up. Keyed by what he's doing. */
export function handTools() {
  const brush = new THREE.Group();
  brush.add(stick(0.62, 0.042, "#5BB5C9"));
  const bristles = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.1), paint("#FFFFFF"));
  bristles.position.set(0, 0.52, -0.075);
  brush.add(bristles);

  const spoon = new THREE.Group();
  spoon.add(stick(0.72, 0.04, "#C99A62"));
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), paint("#C99A62"));
  bowl.scale.set(1, 1.35, 0.5);
  bowl.position.y = 0.76;
  spoon.add(bowl);

  const mug = () => {
    const g = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.28, 24), paint("#E8644A", 0.4));
    const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.01, 24), paint("#4A2E1F", 0.3));
    coffee.position.y = 0.142;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 18), paint("#E8644A", 0.4));
    handle.position.set(0.17, 0, 0);
    g.add(cup, coffee, handle);
    return g;
  };

  const fork = new THREE.Group();
  fork.add(stick(0.42, 0.022, "#C3C8CE"));
  for (const x of [-0.045, 0, 0.045]) {
    const tine = stick(0.16, 0.011, "#C3C8CE");
    tine.position.set(x, 0.48, 0);
    fork.add(tine);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.05, 0.02), paint("#C3C8CE"));
  back.position.y = 0.41;
  fork.add(back);

  return { brushing: brush, cooking: spoon, brewing: mug(), coffee: mug(), eating: fork };
}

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
