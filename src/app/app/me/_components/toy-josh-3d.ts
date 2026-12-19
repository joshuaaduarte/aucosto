// Mini Josh as a 3D vinyl toy: big head, swept-up wavy hair, round wire
// glasses, a mustache, a big toothy grin, a tan corduroy-collar
// jacket over a gray hoodie, jeans and brown boots. Built from simple shapes
// with a dark outline shell (inverted hull) so he reads like a toy at small
// sizes. Every rot and slip sign comes from characterLook() in
// src/lib/mini-me-look.ts, the same numbers the drawn version uses.
//
// Origin is between his feet; he faces +z. About 4.4 units tall.

import * as THREE from "three";
import { characterLook, type MiniMeSlips } from "@/lib/mini-me-look";

export type ToyJosh = {
  group: THREE.Group;
  /** Small idle motion: breathing, flies, rain, floating Zzz. Seconds. */
  tick: (seconds: number) => void;
  dispose: () => void;
};

const OUTLINE = "#33201A";
const deg = (d: number) => (d * Math.PI) / 180;

export function buildToyJosh(stage: number, slips: MiniMeSlips): ToyJosh {
  const v = characterLook(stage, slips);
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(d: T) => {
    disposables.push(d);
    return d;
  };
  const outlineMat = keep(new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide }));

  const vinyl = (color: THREE.ColorRepresentation, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
    keep(new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4, ...opts }));
  const flat = (color: THREE.ColorRepresentation, opts: Partial<THREE.MeshBasicMaterialParameters> = {}) =>
    keep(new THREE.MeshBasicMaterial({ color, ...opts }));

  /** Add a mesh; outline > 0 adds a dark back-face shell that much bigger. */
  const put = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    parent: THREE.Object3D,
    pos: [number, number, number],
    opts: { scale?: [number, number, number]; rot?: [number, number, number]; outline?: number; shadow?: boolean } = {},
  ) => {
    keep(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...pos);
    if (opts.scale) mesh.scale.set(...opts.scale);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    mesh.castShadow = opts.shadow !== false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (opts.outline) {
      const shell = new THREE.Mesh(geometry, outlineMat);
      shell.scale.setScalar(1 + opts.outline);
      shell.castShadow = false;
      mesh.add(shell);
    }
    return mesh;
  };
  const sphere = (r: number, seg = 32) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75));
  const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 8, 20);

  const root = new THREE.Group();
  const body = new THREE.Group(); // leans forward as he slumps
  root.add(body);
  const slump = Math.min(1, stage / 3);
  const melt = Math.max(0, Math.min(1, stage - 3));
  body.rotation.x = slump * 0.12;
  body.scale.set(1 + melt * 0.12, 1 - melt * 0.12, 1 + melt * 0.12);

  // ---------- Boots and jeans ----------
  const boot = vinyl(new THREE.Color("#5B3A26").lerp(new THREE.Color("#A39A8C"), v.stiffMarks));
  const sole = vinyl("#EFE4D2");
  const jeans = vinyl("#3F5578");
  const cuff = vinyl("#5C7299");
  for (const side of [-1, 1]) {
    put(sphere(0.3), boot, root, [side * 0.3, 0.2, 0.08], { scale: [1, 0.66, 1.42], outline: 0.07 });
    put(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 28), sole, root, [side * 0.3, 0.05, 0.08], { scale: [1, 1, 1.42] });
    put(new THREE.CylinderGeometry(0.235, 0.235, 0.12, 24), cuff, body, [side * 0.3, 0.42, 0.02], { outline: 0.06 });
    put(capsule(0.21, 0.42), jeans, body, [side * 0.29, 0.75, 0], { outline: 0.06 });
  }
  put(sphere(0.5), jeans, body, [0, 1.08, 0], { scale: [1.12, 0.55, 0.82], outline: 0.05 });

  // ---------- Hoodie, jacket, collar ----------
  const hoodie = vinyl(v.hoodie, { clearcoat: 0.1, roughness: 0.8 });
  const jacket = vinyl(v.jacket, { clearcoat: 0.15, roughness: 0.75, side: THREE.DoubleSide });
  const collar = vinyl(v.collar, { clearcoat: 0.05, roughness: 0.95 });
  put(new THREE.CylinderGeometry(0.46, 0.55, 1.05, 32), hoodie, body, [0, 1.62, 0], { outline: 0.04 });
  // Jacket: a bell-shaped shell open at the front so the hoodie shows.
  const profile = [
    new THREE.Vector2(0.66, 1.0),
    new THREE.Vector2(0.68, 1.15),
    new THREE.Vector2(0.64, 1.6),
    new THREE.Vector2(0.58, 1.95),
    new THREE.Vector2(0.46, 2.12),
  ];
  const jacketMesh = put(new THREE.LatheGeometry(profile, 40, 0.55, Math.PI * 2 - 1.1), jacket, body, [0, 0, 0], {});
  const jacketShell = new THREE.Mesh(jacketMesh.geometry, keep(new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide })));
  jacketShell.scale.set(1.04, 1.0, 1.04);
  jacketMesh.add(jacketShell);
  // Corduroy ribs: thin darker rings on the jacket.
  const rib = flat(new THREE.Color(v.jacket).lerp(new THREE.Color("#2B1D16"), 0.18));
  for (const y of [1.25, 1.45, 1.65, 1.85]) {
    const r = 0.665 - (y - 1.15) * 0.12;
    put(new THREE.TorusGeometry(r, 0.008, 4, 40, Math.PI * 2 - 1.2), rib, body, [0, y, 0], {
      rot: [Math.PI / 2, 0, Math.PI / 2 + 0.6],
      shadow: false,
    });
  }
  // Collar: a thick corduroy ring with a gap at the front, plus two lapels.
  const collarGeo = new THREE.TorusGeometry(0.43, 0.12, 14, 36, Math.PI * 2 - 1.1);
  collarGeo.rotateZ(0.55);
  collarGeo.rotateX(-Math.PI / 2);
  collarGeo.rotateY(-Math.PI / 2);
  put(collarGeo, collar, body, [0, 2.1, 0], { outline: 0.06 });
  for (const side of [-1, 1]) {
    put(new THREE.BoxGeometry(0.2, 0.42, 0.06), collar, body, [side * 0.27, 1.88, 0.5], {
      rot: [-0.25, side * 0.35, side * -0.35],
      outline: 0.06,
    });
  }
  // Hood bunched at the back of the neck, drawstrings at the front.
  put(new THREE.TorusGeometry(0.3, 0.13, 12, 24), hoodie, body, [0, 2.12, -0.32], {
    rot: [Math.PI / 2.4, 0, 0],
    outline: 0.06,
  });
  const string = flat("#F1F1EE");
  for (const side of [-1, 1]) {
    put(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6), string, body, [side * 0.1, 1.86, 0.5], { shadow: false });
    put(sphere(0.035, 10), string, body, [side * 0.1, 1.68, 0.5], { shadow: false });
  }

  // ---------- Arms ----------
  const skin = vinyl(v.skin, { clearcoat: 0.25, roughness: 0.55 });
  const phoneUp = v.phone;
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.6, 1.98, 0);
    body.add(shoulder);
    const isPhoneArm = side === 1 && phoneUp > 0.3;
    shoulder.rotation.z = side * (isPhoneArm ? 0.25 : 0.28 - slump * 0.12);
    shoulder.rotation.x = isPhoneArm ? -1.15 * phoneUp : 0.05;
    put(capsule(0.17, 0.6), jacket, shoulder, [0, -0.45, 0], { outline: 0.07 });
    put(new THREE.TorusGeometry(0.15, 0.04, 8, 20), collar, shoulder, [0, -0.86, 0], { rot: [Math.PI / 2, 0, 0] });
    put(sphere(0.16), skin, shoulder, [0, -0.98, 0], { outline: 0.07 });
    if (isPhoneArm) {
      const phone = new THREE.Group();
      phone.position.set(-0.05, -1.05, 0.12);
      phone.rotation.x = 1.15 * phoneUp - 0.2;
      shoulder.add(phone);
      put(new THREE.BoxGeometry(0.26, 0.46, 0.05), vinyl("#1E1E24", { roughness: 0.3 }), phone, [0, 0, 0], { outline: 0.06 });
      const screen = flat("#A9DBFF");
      put(new THREE.PlaneGeometry(0.22, 0.4), screen, phone, [0, 0, 0.03], { shadow: false });
      const glow = new THREE.PointLight("#8FC8FF", 1.4 * phoneUp, 2.6, 1.5);
      glow.position.set(0, 0.1, 0.4);
      phone.add(glow);
    }
    arms.push(shoulder);
  }

  // ---------- Head ----------
  const head = new THREE.Group();
  const headBaseY = 3.0;
  head.position.set(0, headBaseY - v.headDy / 40, 0.04);
  head.rotation.set(slump * 0.16 + v.stiffMarks * 0.08, 0, deg(-v.headRot));
  body.add(head);
  put(new THREE.CylinderGeometry(0.2, 0.24, 0.3, 20), skin, body, [0, 2.2, 0], {});
  put(sphere(0.95, 48), skin, head, [0, 0, 0], { scale: [1.06, 0.96, 0.96], outline: 0.035 });
  for (const side of [-1, 1]) {
    put(sphere(0.2), skin, head, [side * 1.0, -0.05, -0.05], { scale: [0.55, 1, 0.8], outline: 0.08 });
  }

  // Eyes: glossy toy eyes; heavy lids when tired or rotting; glazed at the end.
  const eyeOpen = v.eyeRy / 7.5; // 1 open, 0 shut/glazed
  const eyeMat = vinyl(v.glazed ? "#D9DDC4" : "#24170F", { roughness: 0.15, clearcoat: 1 });
  const white = flat("#FFFFFF");
  const bagMat = vinyl(new THREE.Color(v.skin).lerp(new THREE.Color("#6B4A78"), 0.55), { clearcoat: 0 });
  const lidMat = vinyl(v.skinShade, { clearcoat: 0.2 });
  const browMat = vinyl(v.hair, { clearcoat: 0.1 });
  for (const side of [-1, 1]) {
    const ex = side * 0.36;
    const eyeH = v.glazed ? 0.9 : Math.max(0.18, eyeOpen);
    put(sphere(0.15), eyeMat, head, [ex, 0.02, 0.83], { scale: [0.9, 1.25 * eyeH, 0.5] });
    if (v.glazed) {
      put(sphere(0.045, 12), flat("#3A2A1E"), head, [ex + side * -0.02, 0.0, 0.9], {});
    } else if (v.shine > 0.1) {
      put(sphere(0.045, 12), white, head, [ex + 0.05, 0.08 * eyeH, 0.9], { shadow: false });
      put(sphere(0.022, 10), white, head, [ex - 0.04, -0.06 * eyeH, 0.895], { shadow: false });
    }
    if (v.lids > 0.15 && !v.glazed) {
      // Heavy upper lid: a skin dome sitting on the top of the eye.
      put(new THREE.SphereGeometry(0.17, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, head, [ex, 0.02 + 0.17 * (1 - v.lids) * eyeH, 0.84], {
        scale: [0.95, 0.5 + v.lids * 0.5, 0.55],
        rot: [0.15, 0, 0],
      });
    }
    if (v.bags > 0.1) {
      put(sphere(0.11, 16), bagMat, head, [ex, -0.17, 0.85], { scale: [1.3, 0.45 * (0.5 + v.bags * 0.5), 0.4], shadow: false });
    }
    // Brows: thick and dark; slope sad as he rots.
    const brow = side === -1 ? v.browL : v.browR;
    put(capsule(0.05, 0.2), browMat, head, [ex, 0.32 + (v.lids > 0.5 ? -0.03 : 0), 0.86], {
      rot: [0, 0, Math.PI / 2 + deg(brow) * side * -1],
      outline: 0.1,
    });
  }

  // Glasses: round wire frames, lens glare from the phone, a crack at full rot.
  const glasses = new THREE.Group();
  glasses.position.set(0, 0.02, 0.92);
  glasses.rotation.z = deg(v.glassesRot);
  head.add(glasses);
  const wire = keep(new THREE.MeshStandardMaterial({ color: "#5C5650", metalness: 0.7, roughness: 0.3 }));
  const lens = flat("#CFE9FF", { transparent: true, opacity: 0.12 + v.reflect * 0.35, depthWrite: false });
  for (const side of [-1, 1]) {
    put(new THREE.TorusGeometry(0.25, 0.03, 10, 40), wire, glasses, [side * 0.37, 0, 0], {});
    put(new THREE.CircleGeometry(0.235, 32), lens, glasses, [side * 0.37, 0, 0.005], { shadow: false });
    put(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 6), wire, glasses, [side * 0.62, 0.02, -0.42], {
      rot: [Math.PI / 2, 0, 0],
      shadow: false,
    });
  }
  put(new THREE.TorusGeometry(0.1, 0.022, 6, 16, Math.PI), wire, glasses, [0, 0.02, 0.01], {});
  if (v.crack > 0.4) {
    const crack = flat("#FFFFFF");
    const cracks: Array<[number, number]> = [[0.05, 0.6], [-0.06, -0.5], [0.02, 1.4]];
    for (const [dx, a] of cracks) {
      put(new THREE.BoxGeometry(0.2, 0.012, 0.01), crack, glasses, [0.37 + dx, dx, 0.012], { rot: [0, 0, a], shadow: false });
    }
  }

  // Nose, mustache, mouth.
  put(sphere(0.11, 16), vinyl(v.skinShade, { clearcoat: 0.3 }), head, [0, -0.14, 0.93], { scale: [1, 0.85, 0.8] });
  const hairMat = vinyl(v.hair, { clearcoat: 0.25, roughness: 0.6 });
  const hairLight = vinyl(v.hairLight, { clearcoat: 0.25, roughness: 0.6 });
  // Mustache: one soft curved roll above the grin, ends turned down.
  const stache = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.27, -0.07, -0.05),
    new THREE.Vector3(-0.14, 0.01, 0.0),
    new THREE.Vector3(0, -0.01, 0.03),
    new THREE.Vector3(0.14, 0.01, 0.0),
    new THREE.Vector3(0.27, -0.07, -0.05),
  ]);
  put(new THREE.TubeGeometry(stache, 32, 0.05, 10), hairMat, head, [0, -0.3, 0.9], { rot: [-0.3, 0, 0] });
  for (const side of [-1, 1]) put(sphere(0.05, 12), hairMat, head, [side * 0.27, -0.37, 0.86], {});
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.48, 0.81);
  mouth.rotation.x = -0.5;
  head.add(mouth);
  const mouthDark = flat("#4E1E1C");
  const teeth = flat(v.teethFill);
  if (v.grin > 0.15) {
    // Big toothy grin: a dark half-moon with a row of top teeth and a tongue.
    const g = 0.4 + v.grin * 0.6;
    put(new THREE.CircleGeometry(0.24, 32, Math.PI, Math.PI), mouthDark, mouth, [0, 0.04, 0.03], { scale: [1.15, g, 1], shadow: false });
    put(new THREE.PlaneGeometry(0.46, 0.075), teeth, mouth, [0, 0.005, 0.032], { shadow: false });
    put(new THREE.CircleGeometry(0.1, 20, Math.PI, Math.PI), flat("#E07A72"), mouth, [0, -0.13 * g + 0.04, 0.034], { scale: [1.2, 0.6, 1], shadow: false });
  } else if (v.grimace > 0.2) {
    // Teeth not brushed: a clenched grimace with yellow teeth.
    put(new THREE.PlaneGeometry(0.4, 0.15), mouthDark, mouth, [0, 0, 0.03], { shadow: false });
    put(new THREE.PlaneGeometry(0.36, 0.11), teeth, mouth, [0, 0, 0.032], { shadow: false });
    put(new THREE.PlaneGeometry(0.36, 0.012), mouthDark, mouth, [0, 0, 0.034], { shadow: false });
    for (const x of [-0.09, 0, 0.09]) put(new THREE.PlaneGeometry(0.01, 0.11), mouthDark, mouth, [x, 0, 0.034], { shadow: false });
  } else {
    // Flat line, turning to a frown as he rots.
    put(new THREE.TorusGeometry(0.15, 0.025, 8, 20, Math.PI * (0.35 + slump * 0.4)), mouthDark, mouth, [0, -0.14 - slump * 0.02, 0.03], {
      rot: [0, 0, Math.PI / 2 - Math.PI * (0.35 + slump * 0.4) / 2],
      shadow: false,
    });
  }
  if (v.blush > 0.15) {
    const blush = flat("#F08A7A", { transparent: true, opacity: v.blush * 0.55, depthWrite: false });
    for (const side of [-1, 1]) put(sphere(0.13, 16), blush, head, [side * 0.62, -0.25, 0.68], { scale: [1, 0.6, 0.3], shadow: false });
  }
  if (v.drool > 0.4) {
    put(sphere(0.05, 12), flat("#BFE3F0", { transparent: true, opacity: 0.85 }), head, [0.2, -0.62, 0.78], { scale: [0.8, 2.2, 0.8], shadow: false });
  }

  // Hair: big, wavy, swept up and back. A smooth cap over the top and back,
  // then long waves that rise off the forehead and roll back.
  const hair = new THREE.Group();
  head.add(hair);
  put(new THREE.SphereGeometry(1.0, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.3), hairMat, hair, [0, 0.14, -0.04], {
    scale: [1.1, 1.0, 1.05],
    outline: 0.03,
  });
  put(new THREE.SphereGeometry(1.0, 40, 24, Math.PI * 0.88, Math.PI * 1.24, 0, Math.PI * 0.6), hairMat, hair, [0, 0.06, -0.06], {
    scale: [1.1, 1.0, 1.04],
    outline: 0.03,
  });
  type Wave = { p: [number, number, number]; r: number; s: [number, number, number]; rot: [number, number, number]; light?: boolean };
  const waves: Wave[] = [
    // The quiff: three waves lifting off the forehead.
    { p: [-0.42, 0.9, 0.42], r: 0.4, s: [1, 0.62, 1.5], rot: [-0.95, 0, 0.3] },
    { p: [0.04, 1.0, 0.46], r: 0.44, s: [1.05, 0.62, 1.5], rot: [-0.85, 0, 0] },
    { p: [0.46, 0.9, 0.38], r: 0.4, s: [1, 0.62, 1.5], rot: [-0.95, 0, -0.3] },
    // Second row, higher, rolling back.
    { p: [-0.28, 1.18, 0.0], r: 0.44, s: [1, 0.55, 1.45], rot: [-0.45, 0, 0.15] },
    { p: [0.3, 1.2, -0.05], r: 0.44, s: [1, 0.55, 1.45], rot: [-0.45, 0, -0.15] },
    // Sides swept back over the ears, and the back.
    { p: [-0.8, 0.62, 0.0], r: 0.34, s: [0.62, 0.72, 1.45], rot: [-0.45, 0, 0.2] },
    { p: [0.8, 0.62, 0.0], r: 0.34, s: [0.62, 0.72, 1.45], rot: [-0.45, 0, -0.2] },
    { p: [0, 0.72, -0.62], r: 0.52, s: [1.45, 0.95, 0.75], rot: [0.2, 0, 0] },
    // Light catching the tops of the waves.
    { p: [-0.36, 1.13, 0.5], r: 0.16, s: [1, 0.35, 2.0], rot: [-0.95, 0, 0.3], light: true },
    { p: [0.1, 1.24, 0.5], r: 0.18, s: [1, 0.35, 2.0], rot: [-0.85, 0, 0], light: true },
    { p: [0.3, 1.4, 0.0], r: 0.16, s: [1, 0.35, 2.0], rot: [-0.45, 0, -0.15], light: true },
  ];
  for (const w of waves) {
    put(sphere(w.r, 28), w.light ? hairLight : hairMat, hair, w.p, { scale: w.s, rot: w.rot, outline: w.light ? 0 : 0.03 });
  }
  if (v.messy > 0.2) {
    // Bed head: a few strands sticking out.
    const strands: Array<[number, number, number, number]> = [
      [-0.55, 1.35, 0.1, 0.5],
      [0.5, 1.4, -0.2, -0.6],
      [0.1, 1.5, -0.4, 0.2],
      [-0.9, 0.9, -0.3, 1.0],
    ];
    strands.slice(0, Math.ceil(v.messy * 4)).forEach(([x, y, z, tilt]) =>
      put(new THREE.ConeGeometry(0.07, 0.42, 8), hairMat, hair, [x, y, z], { rot: [0.2, 0, tilt], outline: 0.1 }),
    );
  }
  for (const side of [-1, 1]) {
    put(capsule(0.06, 0.12), hairMat, head, [side * 0.99, 0.2, 0.08], {});
  }

  // ---------- Rot and slip signs ----------
  const extras: Array<(t: number) => void> = [];
  const mold = vinyl("#8C9C3E", { clearcoat: 0.6, roughness: 0.4 });
  if (v.mold > 0.1) {
    const spots: Array<[THREE.Object3D, number, number, number, number]> = [
      [head, -0.62, -0.38, 0.62, 0.09],
      [head, 0.7, 0.18, 0.62, 0.07],
      [head, 0.3, -0.62, 0.68, 0.06],
      [body, 0.48, 1.4, 0.48, 0.1],
      [body, -0.5, 1.7, 0.4, 0.08],
      [body, 0.2, 1.25, 0.6, 0.07],
    ];
    spots.slice(0, Math.ceil(v.mold * spots.length)).forEach(([parent, x, y, z, r]) =>
      put(sphere(r, 12), mold, parent, [x, y, z], { scale: [1, 1, 0.55] }),
    );
  }
  if (v.stains > 0.1) {
    const stain = flat("#6E5A3E", { transparent: true, opacity: 0.55, depthWrite: false });
    put(new THREE.CircleGeometry(0.1, 16), stain, body, [0.08, 1.45, 0.5], { shadow: false });
    if (v.stains > 0.5) put(new THREE.CircleGeometry(0.07, 16), stain, body, [-0.1, 1.72, 0.47], { shadow: false });
  }
  if (v.fog > 0.15) {
    // A little rain cloud over his head.
    const cloud = new THREE.Group();
    cloud.position.set(0, 1.95, 0.1);
    cloud.scale.setScalar(0.7);
    head.add(cloud);
    const cloudMat = vinyl("#9EA4AE", { clearcoat: 0 });
    [[0, 0, 0.42], [-0.45, -0.08, 0.32], [0.45, -0.06, 0.34], [0.15, 0.2, 0.3]].forEach(([x, y, r]) =>
      put(sphere(r ?? 0.3, 20), cloudMat, cloud, [x ?? 0, y ?? 0, 0], { outline: 0.06 }),
    );
    const dropMat = flat("#7FB2E8");
    const drops: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i += 1) {
      drops.push(put(capsule(0.025, 0.1), dropMat, cloud, [-0.45 + i * 0.18, -0.45, (i % 2) * 0.15 - 0.05], { shadow: false }));
    }
    extras.push((t) => drops.forEach((d, i) => (d.position.y = -0.4 - ((t * 1.4 + i * 0.37) % 1) * 0.9)));
  }
  if (v.flies > 0.2) {
    const flyMat = flat("#1C1C1C");
    const wingMat = flat("#FFFFFF", { transparent: true, opacity: 0.7 });
    const flies: THREE.Group[] = [];
    for (let i = 0; i < Math.ceil(v.flies * 4); i += 1) {
      const fly = new THREE.Group();
      put(sphere(0.05, 10), flyMat, fly, [0, 0, 0], { shadow: false });
      put(sphere(0.04, 8), wingMat, fly, [0.03, 0.04, 0], { scale: [1.4, 0.4, 0.8], shadow: false });
      put(sphere(0.04, 8), wingMat, fly, [-0.03, 0.04, 0], { scale: [1.4, 0.4, 0.8], shadow: false });
      root.add(fly);
      flies.push(fly);
    }
    extras.push((t) =>
      flies.forEach((fly, i) => {
        const a = t * (1.6 + i * 0.3) + i * 1.7;
        fly.position.set(Math.cos(a) * (1.3 + i * 0.1), 3.2 + Math.sin(a * 1.7) * 0.35 + i * 0.15, Math.sin(a) * (1.2 + i * 0.1));
      }),
    );
  }
  if (v.shrooms > 0.2) {
    const stem = vinyl("#F2E6CF");
    const cap = vinyl("#D2543E", { clearcoat: 0.8 });
    const dot = flat("#FFFFFF");
    const spots: Array<[number, number, number, number]> = [
      [-0.35, 1.42, 0.1, 0.9],
      [0.38, 1.4, -0.15, 0.7],
      [0.02, 1.55, -0.3, 0.6],
    ];
    spots.slice(0, Math.ceil(v.shrooms * 3)).forEach(([x, y, z, s]) => {
      const m = new THREE.Group();
      m.position.set(x, y, z);
      m.scale.setScalar(s);
      hair.add(m);
      put(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 12), stem, m, [0, 0.08, 0], { outline: 0.1 });
      put(new THREE.SphereGeometry(0.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), cap, m, [0, 0.18, 0], { outline: 0.08 });
      put(sphere(0.03, 8), dot, m, [0.08, 0.31, 0.08], { shadow: false });
      put(sphere(0.025, 8), dot, m, [-0.1, 0.28, 0.02], { shadow: false });
    });
  }
  if (v.stink > 0.2) {
    const stinkMat = flat("#A9BC5A", { transparent: true, opacity: 0.75 });
    for (const side of [-1, 1]) {
      const pts = [0, 1, 2, 3, 4].map((i) => new THREE.Vector3(side * (0.85 + Math.sin(i * 1.6) * 0.08), 2.0 + i * 0.18, 0.1));
      put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.025, 6), stinkMat, body, [0, 0, 0], { shadow: false });
    }
  }
  if (v.goo > 0.2) {
    put(new THREE.CircleGeometry(0.9, 32), flat("#8FA34A", { transparent: true, opacity: 0.6 * v.goo, depthWrite: false }), root, [0, 0.03, 0.1], {
      rot: [-Math.PI / 2, 0, 0],
      scale: [1.2, 1, 1],
      shadow: false,
    });
  }
  if (v.stiffMarks > 0.2) {
    const zig = flat("#E0533D");
    for (const side of [-1, 1]) {
      const pts = [0, 1, 2, 3].map((i) => new THREE.Vector3(side * (0.45 + (i % 2) * 0.1), 2.2 + i * 0.08, -0.2));
      put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0), 12, 0.02, 5), zig, body, [0, 0, 0], { shadow: false });
    }
  }
  if (v.breath > 0.2) {
    const puff = flat("#B6D37A", { transparent: true, opacity: 0.7 * v.breath, depthWrite: false });
    const breath = new THREE.Group();
    breath.position.set(0.35, -0.55, 1.05);
    head.add(breath);
    [[0, 0, 0.12], [0.16, 0.06, 0.1], [0.3, 0.14, 0.08]].forEach(([x, y, r]) => put(sphere(r ?? 0.1, 14), puff, breath, [x ?? 0, y ?? 0, 0], { shadow: false }));
    extras.push((t) => (breath.position.x = 0.35 + Math.sin(t * 1.5) * 0.04));
  }

  // Zzz and the hunger bubble are flat cards that always face the camera.
  const label = (draw: (ctx: CanvasRenderingContext2D) => void, size: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (ctx) draw(ctx);
    const texture = keep(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })));
    sprite.scale.set(size, size, 1);
    return sprite;
  };
  if (v.zzz > 0.2) {
    const z = label((ctx) => {
      ctx.font = "bold 92px system-ui, sans-serif";
      ctx.lineWidth = 14;
      ctx.strokeStyle = "#FFFFFF";
      ctx.fillStyle = "#4F5DA8";
      [["Z", 40, 210, 92], ["z", 120, 140, 70], ["z", 180, 80, 54]].forEach(([s, x, y, f]) => {
        ctx.font = `bold ${f}px system-ui, sans-serif`;
        ctx.strokeText(String(s), Number(x), Number(y));
        ctx.fillText(String(s), Number(x), Number(y));
      });
    }, 1.1);
    z.position.set(-1.15, 4.1, 0);
    root.add(z);
    extras.push((t) => (z.position.y = 4.1 + Math.sin(t * 1.2) * 0.12));
  }
  if (v.hungry > 0.2) {
    const bubble = label((ctx) => {
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#33201A";
      ctx.lineWidth = 8;
      const blob = (x: number, y: number, r: number) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      blob(40, 225, 12);
      blob(70, 190, 18);
      ctx.beginPath();
      ctx.ellipse(150, 105, 95, 80, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Empty plate, fork and knife.
      ctx.fillStyle = "#F1ECE2";
      ctx.beginPath();
      ctx.ellipse(150, 110, 52, 40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(150, 110, 32, 24, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(82, 75);
      ctx.lineTo(82, 150);
      ctx.moveTo(218, 75);
      ctx.lineTo(218, 150);
      ctx.stroke();
    }, 1.25);
    bubble.position.set(1.25, 4.3, 0);
    root.add(bubble);
    extras.push((t) => (bubble.position.y = 4.3 + Math.sin(t * 0.9 + 1) * 0.08));
  }
  if (v.sparkle > 0.3) {
    const star = flat("#FFD25A");
    const sparks = [
      put(new THREE.OctahedronGeometry(0.1), star, root, [-1.1, 3.6, 0.3], { shadow: false }),
      put(new THREE.OctahedronGeometry(0.07), star, root, [1.15, 3.2, 0.2], { shadow: false }),
    ];
    extras.push((t) => sparks.forEach((s, i) => s.scale.setScalar(0.7 + Math.abs(Math.sin(t * 2 + i)) * 0.6)));
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === outlineMat) o.castShadow = false;
  });

  return {
    group: root,
    tick: (t) => {
      const breathe = Math.sin(t * 1.8) * (0.025 - slump * 0.012);
      body.scale.y = (1 - melt * 0.12) * (1 + breathe * 0.4);
      head.position.y = headBaseY - v.headDy / 40 + breathe;
      head.rotation.z = deg(-v.headRot) + Math.sin(t * 0.7) * 0.03 * (1 - slump);
      if (arms[0]) arms[0].rotation.z = -(0.28 - slump * 0.12) + Math.sin(t * 1.8) * 0.02;
      for (const f of extras) f(t);
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
