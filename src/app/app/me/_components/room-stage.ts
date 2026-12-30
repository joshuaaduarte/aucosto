// What stays between Mini Josh's rooms, so going from one to the next doesn't
// start over: the renderer with its compiled shaders, the soft reflections, the
// film step, and every room and person already read from its file. Compiling
// shaders is nearly all of the wait on a real screen, and a new renderer throws
// them away, so there is one per canvas for as long as the page is open.
//
// A room on screen is a copy: it shares the shapes with the one kept here and
// has paints of its own, which it is free to change.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { artUrl } from "@/lib/mini-me-art";
import { RoomPicture } from "./room-picture";

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

/** Everything read so far this visit, untouched. */
const files = new Map<string, Promise<THREE.Group>>();

/** The file as it came, read once. Never change what this hands back: use `copyOf`. */
export function readArt(name: string): Promise<THREE.Group> {
  let file = files.get(name);
  if (!file) {
    file = loader.loadAsync(artUrl(name)).then((gltf) => {
      gltf.scene.traverse((node) => {
        const shape = (node as THREE.Mesh).geometry;
        if (shape) shape.userData.kept = "file";
      });
      return gltf.scene;
    });
    // A failed read is tried again next time.
    file.catch(() => files.delete(name));
    files.set(name, file);
  }
  return file;
}

/** A copy to show: the same shapes, its own paints. */
export async function copyOf(name: string): Promise<THREE.Object3D> {
  const copy = (await readArt(name)).clone(true);
  const paints = new Map<THREE.Material, THREE.Material>();
  const paint = (from: THREE.Material) => {
    const had = paints.get(from);
    if (had) return had;
    const made = from.clone();
    paints.set(from, made);
    return made;
  };
  copy.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material);
  });
  return copy;
}

export type Stage = {
  renderer: THREE.WebGLRenderer;
  reflections: THREE.Texture;
  picture: RoomPicture;
  /** Hold on to the paints of the last copy of a room: a shader lives only as long as something uses it. */
  hold: (room: string, paints: THREE.Material[]) => void;
};

const stages = new Map<HTMLCanvasElement, Stage & { close: () => void }>();

export function stageFor(canvas: HTMLCanvasElement): Stage {
  const had = stages.get(canvas);
  if (had) return had;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Shadows don't change when only the view does, so the room says when to draw them again.
  renderer.shadowMap.autoUpdate = false;
  // Asking each shader how it went makes the page wait for it.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const picture = new RoomPicture(renderer);
  const held = new Map<string, THREE.Material[]>();
  const stage = {
    renderer,
    reflections,
    picture,
    hold: (room: string, paints: THREE.Material[]) => {
      held.get(room)?.forEach((m) => m.dispose());
      held.set(room, paints);
    },
    close: () => {
      for (const paints of held.values()) paints.forEach((m) => m.dispose());
      picture.dispose();
      reflections.dispose();
      pmrem.dispose();
      renderer.dispose();
      // The shapes stay in memory for the next visit; the graphics card gets its room back.
      for (const file of files.values())
        void file.then(
          (root) => root.traverse((node) => (node as THREE.Mesh).geometry?.dispose()),
          () => {},
        );
    },
  };
  stages.set(canvas, stage);
  return stage;
}

/** Leaving the page. */
export function closeStage(canvas: HTMLCanvasElement) {
  stages.get(canvas)?.close();
  stages.delete(canvas);
}
