// The small things that keep moving in Mini Josh's places when he doesn't:
// the office clock (real time), the test drone hovering over its pad, the
// park's ducks, fountain, butterflies and clouds. Each is a named node in the
// scene's GLB; a scene without them simply has nothing to move.

import * as THREE from "three";

/** Ducks swim this oval (inside the lily pads), the ducklings following. */
const POND = { x: -3.05, z: -3.4, rx: 0.5, rz: 0.3 };
const DUCK_GAP = 1.35;

/** Sets everything to where it is at `ms`. With reduced motion, call it with 0: a still, tidy scene. */
export type SceneLife = (ms: number) => void;

export function sceneLife(room: THREE.Object3D): SceneLife {
  const find = (name: string) => room.getObjectByName(name) ?? null;
  const all = (prefix: string) => {
    const out: THREE.Object3D[] = [];
    for (let i = 0; ; i += 1) {
      const node = find(`${prefix}_${i}`);
      if (!node) return out;
      out.push(node);
    }
  };

  const hour = find("clock_hour");
  const minute = find("clock_minute");
  const drone = find("hover_drone");
  const droneY = drone?.position.y ?? 0;
  const ducks = all("duck");
  const drops = all("drop");
  const butterflies = all("butterfly").map((node) => ({
    node,
    home: node.position.clone(),
    wings: node.children.filter((c) => c.name.startsWith("wing_")).map((wing) => ({ wing, side: wing.name.startsWith("wing_l") ? -1 : 1 })),
  }));
  const clouds = all("cloud").map((node) => ({ node, x: node.position.x }));
  for (const { node } of clouds)
    node.traverse((part) => {
      // A cloud's shadow would read as a stain on the lawn.
      part.castShadow = false;
      part.receiveShadow = false;
    });

  return (ms) => {
    const t = ms / 1000;
    if (hour && minute) {
      const now = new Date();
      const minutes = now.getMinutes() + now.getSeconds() / 60;
      // The clock faces +x, so clockwise is a negative turn about x seen from the room.
      minute.rotation.x = clockTurn(minutes / 60);
      hour.rotation.x = clockTurn(((now.getHours() % 12) + minutes / 60) / 12);
    }
    if (drone) {
      drone.position.y = droneY + 0.09 * Math.sin(t * 1.6);
      drone.rotation.set(0.05 * Math.sin(t * 1.1), 0.5 * Math.sin(t * 0.33), 0.05 * Math.cos(t * 1.3));
    }
    ducks.forEach((duck, i) => {
      const a = t * 0.16 - i * DUCK_GAP;
      duck.position.x = POND.x + Math.cos(a) * POND.rx;
      duck.position.z = POND.z + Math.sin(a) * POND.rz;
      duck.rotation.y = Math.atan2(-Math.cos(a) * POND.rz, -Math.sin(a) * POND.rx);
    });
    drops.forEach((drop, k) => {
      const p = (t * 0.85 + Math.floor(k / 8) / 3 + (k % 2) / 6) % 1;
      const a = ((k % 8) / 8) * Math.PI * 2;
      // Up out of the top, clear of the dish's rim, down into the basin.
      drop.position.set(Math.cos(a) * 0.7 * p, 1.3 + 1.39 * p - 2.15 * p * p, Math.sin(a) * 0.7 * p);
    });
    butterflies.forEach(({ node, home, wings }, i) => {
      const s = t * 0.55 + i * 2.1;
      node.position.set(home.x + 0.34 * Math.sin(s), home.y + 0.14 * Math.sin(s * 2.3), home.z + 0.28 * Math.sin(s * 1.4 + 1));
      node.rotation.y = s * 0.9;
      const flap = 0.55 + 0.6 * Math.sin(t * 15 + i);
      for (const { wing, side } of wings) wing.rotation.z = side * flap;
    });
    clouds.forEach(({ node, x }, i) => {
      node.position.x = x + 0.45 * Math.sin(t * 0.05 + i * 2);
    });
  };
}

/** How far a hand turns (radians about x) for a share of the way round the dial, on a clock facing +x. */
export function clockTurn(share: number): number {
  return -share * Math.PI * 2;
}
