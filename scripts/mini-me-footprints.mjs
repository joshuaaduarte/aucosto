// Measures every named piece of Mini Josh's scenes (public/mini-me/<scene>.glb)
// and writes src/lib/mini-me-footprints.json: one box per top-level node, in
// the app's coordinates. tests/mini-me-scenes.test.ts checks stations, walking
// lanes and Decorate spots against these boxes, so run this after any art
// rebuild:  node scripts/mini-me-footprints.mjs
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const SCENES = ["living", "loft", "kitchen", "bedroom", "bath", "office", "car", "park"];
const round = (n) => Math.round(n * 100) / 100;
const out = {};
for (const scene of SCENES) {
  const file = readFileSync(new URL(`../public/mini-me/${scene}.glb`, import.meta.url));
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((resolve, reject) =>
    loader.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), "", resolve, reject),
  );
  gltf.scene.updateMatrixWorld(true);
  // Pieces sit one level under the scene's own root node.
  let root = gltf.scene;
  while (root.children.length === 1 && root.children[0].children.length > 0) root = root.children[0];
  const boxes = {};
  for (const node of root.children) {
    if (!node.name) continue;
    // Clutter groups (slip_*, mess_*) are several small things spread over the
    // room: one box each ("mess_1/sock"), not one box round them all.
    const parts = /^(slip_|mess_)/.test(node.name) && node.children.length > 1 ? node.children : [node];
    parts.forEach((part, i) => {
      const box = new THREE.Box3().setFromObject(part);
      if (box.isEmpty()) return;
      const name = part === node ? node.name : `${node.name}/${part.name || i}`;
      boxes[name] = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].map(round);
    });
  }
  out[scene] = Object.fromEntries(Object.entries(boxes).sort(([a], [b]) => a.localeCompare(b)));
}
writeFileSync(new URL("../src/lib/mini-me-footprints.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(SCENES.map((s) => `${s}: ${Object.keys(out[s]).length} pieces`).join(", "));
