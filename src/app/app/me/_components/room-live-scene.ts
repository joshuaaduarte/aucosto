// The live 3D room on Mini Josh's page. Loads the room and the model for
// his mood (both made in Blender, public/mini-me/), shows only the pieces
// the day calls for (src/lib/mini-me-look.ts roomPieces), lights the room
// by mood and hour, and lets you turn it. Loaded on his page only, so
// three.js never reaches Today's bundle.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SWITCHABLE_PIECES, type RoomLight } from "@/lib/mini-me-look";

export type LiveRoomOptions = {
  roomUrl: string;
  joshUrl: string;
  pieces: string[];
  light: RoomLight;
  /** Animate breathing; off when the person asks for reduced motion. */
  motion: boolean;
};

export type LiveRoomHandle = {
  setYaw: (radians: number) => void;
  resize: (width: number, height: number) => void;
  /** Draw one frame; returns false once nothing is moving. */
  frame: (ms: number) => void;
  dispose: () => void;
};

// Blender's Z-up room in three's Y-up: (x, y, z) -> (x, z, -y).
const SPOT = new THREE.Vector3(0.4, 0.02, 0.6);
const LAMP = new THREE.Vector3(-4.1, 3.15, 3.6);
const FAIRY = new THREE.Vector3(0, 5.0, -4.0);
const BENCH = new THREE.Vector3(2.6, 2.4, -3.2);
const LOOK_AT = new THREE.Vector3(0.2, 1.9, 0);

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
  const [room, josh] = await Promise.all([loadGlb(loader, opts.roomUrl), loadGlb(loader, opts.joshUrl)]);

  const pivot = new THREE.Group();
  scene.add(pivot);
  pivot.add(room);
  josh.position.copy(SPOT);
  josh.rotation.y = 0.5;
  pivot.add(josh);

  // Show only what the day calls for.
  const shown = new Set(opts.pieces);
  const switchable = new Set<string>(SWITCHABLE_PIECES);
  for (const root of [room, josh]) {
    root.traverse((node) => {
      if (switchable.has(node.name)) node.visible = shown.has(node.name);
      if (node.name === "sun") node.visible = !light.night;
      if (node.name === "moon") node.visible = light.night;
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
        if (material?.name === "lens") mesh.castShadow = false;
      }
    });
  }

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
  if (shown.has("unlock_lamp")) {
    const lamp = new THREE.PointLight("#FFC978", light.night || light.dim > 0.5 ? 14 : 4, 10, 1.6);
    lamp.position.copy(LAMP);
    scene.add(lamp);
  }
  if (shown.has("shop_fairy_lights")) {
    const fairy = new THREE.PointLight("#FFD889", light.night ? 10 : 3, 9, 1.8);
    fairy.position.copy(FAIRY);
    scene.add(fairy);
  }
  if (shown.has("focus_drone")) {
    const desk = new THREE.PointLight("#FFE1A0", 6, 5, 1.6);
    desk.position.copy(BENCH);
    scene.add(desk);
  }
  if (light.phoneGlow > 0) {
    const glow = new THREE.PointLight("#8FC8FF", 3 * light.phoneGlow, 3.5, 1.5);
    glow.position.set(SPOT.x + 0.3, 2.2, SPOT.z + 1.2);
    scene.add(glow);
  }

  const camera = new THREE.PerspectiveCamera(26, width / height, 0.5, 120);
  let yaw = 0;
  let w = width;
  let h = height;
  const place = () => {
    const aspect = w / h;
    // Back off on tall screens so the whole room fits.
    const r = 27 * Math.max(1, 1.36 / Math.max(0.6, aspect));
    const a = Math.PI / 4 + yaw;
    camera.position.set(Math.sin(a) * r * 0.74, r * 0.56, Math.cos(a) * r * 0.74);
    camera.aspect = aspect;
    camera.lookAt(LOOK_AT);
    camera.updateProjectionMatrix();
  };
  place();

  const baseY = josh.scale.y;
  return {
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
    frame: (ms) => {
      if (opts.motion) {
        // Breathing: a slow, small rise and fall.
        const t = ms / 1000;
        josh.scale.y = baseY * (1 + 0.012 * Math.sin(t * 1.7));
        josh.rotation.y = 0.5 + 0.03 * Math.sin(t * 0.45);
      }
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
