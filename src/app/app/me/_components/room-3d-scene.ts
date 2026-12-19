// The 3D room on Mini Josh's page: a small floating diorama built from
// simple shapes (no model files), lit warm when he's well and dark at night
// when he's rotting. The drawn Mini Josh stands in it as an overlay; this
// module only reports where his feet are on screen. Loaded on his page
// only, so three.js never reaches Today's bundle.

import * as THREE from "three";
import type { MiniMeSlips, MiniMeUnlocks } from "@/lib/mini-me-look";

export type RoomOptions = { stage: number; slips: MiniMeSlips; unlocks: MiniMeUnlocks };

export type RoomHandle = {
  /** Screen position (CSS px) of his feet and how tall he should be. */
  figure: () => { x: number; y: number; height: number };
  setYaw: (radians: number) => void;
  resize: (width: number, height: number) => void;
  render: () => void;
  dispose: () => void;
};

const FEET = new THREE.Vector3(0.6, 0.1, 1.0);
const HEAD = new THREE.Vector3(0.6, 4.4, 1.0);

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), clamp01(t));

export function buildRoom(canvas: HTMLCanvasElement, width: number, height: number, opts: RoomOptions): RoomHandle {
  const { stage, slips, unlocks } = opts;
  const t = clamp01(stage / 4);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);
  const pivot = new THREE.Group();
  scene.add(pivot);

  const disposables: Array<{ dispose: () => void }> = [];
  const mat = (color: THREE.ColorRepresentation, roughness = 0.85) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness });
    disposables.push(m);
    return m;
  };
  const add = (geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number, parent: THREE.Object3D = pivot) => {
    disposables.push(geometry);
    const mesh = new THREE.Mesh(geometry, mat(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, parent?: THREE.Object3D) =>
    add(new THREE.BoxGeometry(w, h, d), c, x, y, z, parent);
  const sph = (r: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, s: [number, number, number] = [1, 1, 1], parent?: THREE.Object3D) => {
    const mesh = add(new THREE.SphereGeometry(r, 28, 20), c, x, y, z, parent);
    mesh.scale.set(...s);
    return mesh;
  };
  const cyl = (rt: number, rb: number, h: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, parent?: THREE.Object3D) =>
    add(new THREE.CylinderGeometry(rt, rb, h, 28), c, x, y, z, parent);
  const rbox = (w: number, h: number, d: number, r: number, c: THREE.ColorRepresentation, x: number, y: number, z: number) => {
    const shape = new THREE.Shape();
    const hw = w / 2 - r;
    const hd = d / 2 - r;
    shape.moveTo(-hw, -d / 2);
    shape.lineTo(hw, -d / 2);
    shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -hd);
    shape.lineTo(w / 2, hd);
    shape.quadraticCurveTo(w / 2, d / 2, hw, d / 2);
    shape.lineTo(-hw, d / 2);
    shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, hd);
    shape.lineTo(-w / 2, -hd);
    shape.quadraticCurveTo(-w / 2, -d / 2, -hw, -d / 2);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: true,
      bevelThickness: r * 0.6,
      bevelSize: r * 0.6,
      bevelSegments: 3,
      curveSegments: 6,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -h / 2, 0);
    return add(g, c, x, y, z);
  };

  // Light: warm sun through the window when he's well, cold moonlight later.
  const hemi = new THREE.HemisphereLight(
    mix("#FFF4E0", "#9A9CC4", t),
    mix("#C9A27A", "#4E4658", t),
    Math.max(0.85, 1.25 - stage * 0.1),
  );
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(mix("#FFE2B0", "#8A96D0", t), Math.max(1.2, 2.4 - stage * 0.3));
  sun.position.set(-6, 10, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  // The block, floor planks and two walls.
  rbox(10.4, 0.9, 10.4, 0.3, mix("#B98A5E", "#4A3E38", t), 0, -0.45, 0);
  for (let i = 0; i < 10; i += 1) box(0.98, 0.06, 10, mix(i % 2 ? "#E2B27D" : "#D8A570", "#5E5049", t), -4.5 + i, 0.03, 0);
  box(10, 6, 0.4, mix("#FBEAD0", "#3A3646", t), 0, 3, -5);
  box(0.4, 6, 10, mix("#F2DDBB", "#33303E", t), -5, 3, 0);
  box(10, 0.3, 0.5, "#FFF6E6", 0, 0.15, -4.8);
  box(0.5, 0.3, 10, "#FFF6E6", -4.8, 0.15, 0);

  // Window: sky, sun or moon, frame, curtains closing as he rots.
  const skyGeo = new THREE.PlaneGeometry(2.6, 2.6);
  const skyMat = new THREE.MeshBasicMaterial({ color: mix("#BDE6FF", "#1A1D38", t) });
  disposables.push(skyGeo, skyMat);
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.position.set(-1.2, 3.6, -4.79);
  pivot.add(sky);
  const discGeo = new THREE.CircleGeometry(0.35, 28);
  const discMat = new THREE.MeshBasicMaterial({ color: stage < 2 ? "#FFD25A" : "#F4E9B8" });
  disposables.push(discGeo, discMat);
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.set(-0.5, 4.2, -4.78);
  pivot.add(disc);
  box(2.9, 0.2, 0.3, "#FFF6E6", -1.2, 2.25, -4.7);
  box(2.9, 0.15, 0.25, "#FFF6E6", -1.2, 4.95, -4.7);
  box(0.15, 2.8, 0.25, "#FFF6E6", -2.6, 3.6, -4.7);
  box(0.15, 2.8, 0.25, "#FFF6E6", 0.2, 3.6, -4.7);
  box(0.1, 2.8, 0.2, "#FFF6E6", -1.2, 3.6, -4.7);
  const curtain = mix("#F29A7A", "#3C3142", t);
  box(1 + t * 0.6, 3.2, 0.12, curtain, -3.1 + t * 0.35, 3.5, -4.6);
  box(1 + t * 0.6, 3.2, 0.12, curtain, 0.7 - t * 0.35, 3.5, -4.6);

  // Short sleep: coffee cups on the sill. Nothing eaten: a takeout box.
  if (slips.tired > 0) {
    cyl(0.14, 0.11, 0.32, "#F1EADB", -2.2, 2.52, -4.62);
    cyl(0.14, 0.11, 0.32, "#FBF7EE", -1.85, 2.52, -4.62);
    cyl(0.12, 0.1, 0.28, "#E3C79A", -1.55, 2.5, -4.62).rotation.z = 1.2;
  }
  if (slips.hungry > 0) {
    box(0.55, 0.4, 0.4, "#F4F1EA", -0.4, 2.56, -4.62);
    const plate = cyl(0.42, 0.38, 0.05, "#F1EADB", 2.2, 0.1, 2.6);
    plate.receiveShadow = true;
  }

  // Shelf with books and two habit plants that wilt after two misses.
  box(2.6, 0.15, 0.7, "#C98E5A", 2.6, 3.9, -4.5);
  (
    [
      ["#E07A5F", 0.25, 0.8],
      ["#F2C14E", 0.3, 0.95],
      ["#5D9A6B", 0.25, 0.7],
    ] as const
  ).forEach(([c, w, h], i) => box(w, h, 0.5, c, 1.6 + i * 0.32, 3.97 + h / 2, -4.5));
  const alive = "#7CC47A";
  const dead = "#A88A48";
  cyl(0.22, 0.17, 0.35, "#E59A6C", 2.9, 4.15, -4.5);
  sph(0.3, slips.habitsMissed >= 1 ? dead : alive, 2.9, 4.5, -4.5, slips.habitsMissed >= 1 ? [1, 0.6, 1] : [1, 1, 1]);
  cyl(0.22, 0.17, 0.35, "#7FA6C9", 3.5, 4.15, -4.5);
  sph(0.3, slips.habitsMissed >= 2 ? dead : alive, 3.5, 4.5, -4.5, slips.habitsMissed >= 2 ? [1, 0.6, 1] : [1, 1, 1]);

  // A little chart he made, or the Dash poster once unlocked.
  if (unlocks.poster) {
    box(1.1, 1.5, 0.08, "#24324A", 3.6, 2.4, -4.76);
    box(0.35, 0.7, 0.05, "#F2C14E", 3.6, 2.5, -4.7);
  } else {
    box(1.0, 0.8, 0.08, "#FFFBF2", 3.6, 2.6, -4.76);
    box(0.6, 0.06, 0.04, "#5D9A6B", 3.6, 2.6, -4.7).rotation.z = 0.5;
  }

  // Money not caught up: bills on the wall, envelopes on the floor.
  if (slips.money > 0) {
    box(0.55, 0.5, 0.04, "#FCE49B", 1.05, 3.0, -4.77).rotation.z = -0.1;
    box(0.5, 0.45, 0.04, "#FCE49B", 1.25, 2.4, -4.77).rotation.z = 0.12;
    box(0.7, 0.04, 0.45, "#FBF7EE", 2.3, 0.1, 1.2).rotation.y = 0.3;
    box(0.7, 0.04, 0.45, "#F6E1DC", 2.6, 0.14, 1.5).rotation.y = -0.2;
  }

  // Unlocks: bed, lamp, hoodie.
  if (unlocks.bed) {
    rbox(3.0, 0.7, 4.2, 0.15, "#C98E5A", -3.2, 0.45, -2.6);
    rbox(2.8, 0.45, 4.0, 0.18, "#FFFBF2", -3.2, 1.0, -2.6);
    rbox(2.85, 0.3, 2.4, 0.18, mix("#8EC3E6", "#3A3D4A", t), -3.2, 1.2, -1.7);
    rbox(1.6, 0.3, 0.8, 0.2, "#FFFFFF", -3.2, 1.35, -4.0);
    box(3.0, 1.6, 0.3, "#B57C4A", -3.2, 1.3, -4.75);
  }
  if (unlocks.lamp) {
    cyl(0.35, 0.4, 0.1, "#7C6A5C", -4.2, 0.1, 2.6);
    cyl(0.05, 0.05, 3.2, "#2B1D16", -4.2, 1.7, 2.6);
    cyl(0.35, 0.6, 0.6, "#F7D9A6", -4.2, 3.4, 2.6);
    const lamp = new THREE.PointLight("#FFC978", stage < 2.5 ? 6 - stage * 2 : 0.25, 9, 1.6);
    lamp.position.set(-4.2, 3.2, 2.6);
    scene.add(lamp);
  }
  if (unlocks.hoodie) {
    const hoodie = box(1.1, 1.3, 0.25, "#3E6FA8", -4.75, 3.2, 1.2);
    hoodie.rotation.y = Math.PI / 2;
  }

  // Rug, big plant wilting with the rot.
  const rug = cyl(2.8, 2.8, 0.05, mix("#F4C2A5", "#443E42", t), 0.8, 0.09, 1.2);
  rug.scale.z = 0.8;
  cyl(0.5, 0.38, 0.8, "#D9825B", 4.0, 0.45, -3.6);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    sph(0.42, mix("#7CC47A", "#7C5E36", t), 4.0 + Math.cos(a) * 0.45, 1.5 - t * 0.8 + (i % 2) * 0.35, -3.6 + Math.sin(a) * 0.45, [1, 0.55, 1]);
  }

  // The rot spreads to the room: laundry, then mess, then trash bags.
  if (stage >= 1.5) {
    sph(0.7, "#8FA6C4", -1.6, 0.25, 3.2, [1.4, 0.45, 1]);
    sph(0.4, "#E8B04B", -1.2, 0.4, 3.4, [1.2, 0.5, 1]);
  }
  if (stage >= 2.4) {
    box(1.1, 0.08, 1.1, "#D9B07A", 1.6, 0.12, 3.6).rotation.y = 0.4;
    cyl(0.12, 0.12, 0.35, "#C0533A", 3.0, 0.2, 2.4);
    cyl(0.12, 0.12, 0.35, "#5E8FB8", 3.3, 0.12, 2.2).rotation.z = Math.PI / 2;
  }
  if (stage >= 3.2) {
    sph(0.6, "#3D3B44", -3.6, 0.55, 3.8, [1, 1.1, 1]);
    sph(0.5, "#4A4852", -2.9, 0.45, 4.2, [1, 1.1, 1]);
  }

  // Running shoes by the door; dusty when he hasn't moved.
  if (unlocks.shoes || slips.stiff > 0) {
    const shoe = slips.stiff > 0 ? "#B9A49B" : "#E07A5F";
    sph(0.3, shoe, -3.6, 0.2, 1.4, [1.5, 0.6, 0.8]);
    sph(0.3, shoe, -3.5, 0.2, 1.9, [1.5, 0.6, 0.8]);
  }

  // Arlo on his cushion: head up and tail high when Josh is well.
  if (unlocks.arlo) {
    const dog = new THREE.Group();
    dog.position.set(2.6, 0.1, -1.6);
    dog.rotation.y = -2.2;
    pivot.add(dog);
    const sad = stage > 2;
    cyl(1.1, 1.1, 0.25, "#9CC7B4", 0, 0.12, 0, dog).scale.z = 0.7;
    sph(0.55, "#C98A4E", 0, 0.6, 0, [1.5, 0.75, 1], dog);
    sph(0.4, "#C98A4E", -0.75, sad ? 0.6 : 0.9, 0, [1, 1, 1], dog);
    sph(0.22, "#F6E7D2", -1.08, sad ? 0.52 : 0.82, 0, [1.1, 0.8, 1], dog);
    sph(0.07, "#2B1D16", -1.3, sad ? 0.55 : 0.86, 0, [1, 1, 1], dog);
    sph(0.18, "#7A4A28", -0.65, sad ? 0.75 : 1.08, 0.33, [0.6, 1.4, 0.6], dog);
    sph(0.18, "#7A4A28", -0.65, sad ? 0.75 : 1.08, -0.33, [0.6, 1.4, 0.6], dog);
    const tail = cyl(0.07, 0.07, 0.7, "#B9783F", 0.85, sad ? 0.45 : 0.95, 0, dog);
    tail.rotation.z = sad ? 1.2 : -0.6;
  }

  // A soft shadow where he stands.
  const shadowGeo = new THREE.CircleGeometry(0.85, 28);
  const shadowMat = new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.18 });
  disposables.push(shadowGeo, shadowMat);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(FEET.x, 0.12, FEET.z);
  pivot.add(shadow);

  // Phone glow at night.
  if (stage >= 1.5) {
    const glow = new THREE.PointLight("#8FC8FF", 1.2 * clamp01(stage - 1.5), 3.5);
    glow.position.set(FEET.x + 0.4, 2.4, FEET.z + 0.6);
    scene.add(glow);
  }

  let yaw = 0;
  let w = width;
  let h = height;
  const place = () => {
    const r = Math.hypot(13, 13);
    const a = Math.PI / 4 + yaw;
    camera.position.set(Math.sin(a) * r, 11.5, Math.cos(a) * r);
    camera.lookAt(0, 1.4, 0);
    camera.aspect = w / h;
    // Tall phones: back off so the whole block fits.
    camera.fov = w / h < 1 ? 30 / Math.max(0.62, w / h) : 30;
    camera.updateProjectionMatrix();
  };
  place();

  const project = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  };

  return {
    figure: () => {
      const feet = project(FEET);
      const head = project(HEAD);
      return { x: feet.x, y: feet.y, height: Math.max(40, feet.y - head.y) };
    },
    setYaw: (radians) => {
      yaw = radians;
      place();
    },
    resize: (nw, nh) => {
      w = nw;
      h = nh;
      renderer.setSize(nw, nh, false);
      place();
    },
    render: () => renderer.render(scene, camera),
    dispose: () => {
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
