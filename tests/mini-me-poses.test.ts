import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Rig } from "@/app/app/me/_components/limbs";
import { lerpPose, poseFor, type Pose, type Stand } from "@/app/app/me/_components/poses";
import { HandTools } from "@/app/app/me/_components/room-props";
import { STATION_DEFS } from "@/lib/mini-me-scenes";
import { axes } from "@/lib/mini-me-camera";
import type { ActivityKey, StationKey } from "@/lib/mini-me-routine";

// His joints, where the art has them (public/mini-me/josh-*.glb).
function him() {
  const josh = new THREE.Group();
  const add = (name: string, at: [number, number, number], to: THREE.Object3D) => {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.set(...at);
    to.add(node);
    return node;
  };
  const body = add("body", [0, 0, 0], josh);
  add("arm_l_pivot", [-0.56, 1.66, 0], body);
  add("arm_r_pivot", [0.56, 1.66, 0], body);
  add("leg_l_pivot", [-0.27, 0.84, 0], josh);
  add("leg_r_pivot", [0.27, 0.84, 0], josh);
  const head = add("head", [0, 2.42, -0.02], body);
  const book = add("prop_book", [0, 1.5, 0.7], body);
  const hammer = add("prop_hammer", [0, -0.8, 0], body.getObjectByName("arm_r_pivot")!);
  const rig = new Rig(josh);
  return { josh, body, head, rig, tools: new HandTools(josh, head, rig, book, hammer) };
}

const DOES: Array<[ActivityKey, StationKey]> = [
  ["brushing", "basin"], ["cooking", "stove"], ["brewing", "brew"], ["dishes", "sink"], ["eating", "table"], ["relaxing", "sofa"],
  ["reading", "beanbag"], ["reading", "bedside"], ["arlo", "arlo"], ["meditating", "floor"], ["stretching", "center"], ["waving", "center"],
  ["working", "desk"], ["printing", "printer"], ["woodworking", "bench"], ["tinkering", "bench"], ["dressing", "closet"],
  ["office_work", "office_desk"], ["whiteboard", "whiteboard"], ["coffee", "coffee"], ["meeting", "meeting"], ["driving", "driver_seat"],
  ["jogging", "track"], ["walking", "track"], ["walking_arlo", "track"],
];
const standAt = (station: StationKey): Stand => {
  const s = STATION_DEFS[station];
  return { x: s.at[0], y: 0.02 + s.lift, z: s.at[1], yaw: s.yaw };
};

function at(key: ActivityKey, station: StationKey, t: number) {
  const he = him();
  const stand = standAt(station);
  const p = poseFor(key, t, stand);
  he.rig.pose(p);
  he.head.rotation.set(p.head, p.turn, p.tilt);
  he.tools.show(key);
  he.tools.place(key, p, t);
  he.josh.updateMatrixWorld(true);
  const hand = (side: "armL" | "armR") => he.rig[side]!.end.getWorldPosition(new THREE.Vector3());
  /** A point of the room in his space. */
  const room = (x: number, y: number, z: number) => {
    const yaw = stand.yaw + p.spin;
    const [dx, dz] = [x - stand.x, z - stand.z];
    return new THREE.Vector3(dx * Math.cos(yaw) - dz * Math.sin(yaw), y - stand.y, dx * Math.sin(yaw) + dz * Math.cos(yaw));
  };
  const tool = (x: number, y: number, z: number) => he.josh.children.find((c) => c.name === (key === "woodworking" ? "prop_hammer" : `prop_${key}`))!.localToWorld(new THREE.Vector3(x, y, z));
  const mouth = he.head.localToWorld(new THREE.Vector3(0, 1.88, 0.78).sub(he.head.position));
  return { ...he, p, hand, room, tool, mouth };
}
const moments = Array.from({ length: 150 }, (_, i) => i * 0.2);

describe("Mini Josh's hands", () => {
  for (const [key, station] of DOES)
    it(`${key} (${station}): get where they're put, and stay out of his head`, () => {
      for (const t of moments) {
        const m = at(key, station, t);
        for (const side of ["armL", "armR"] as const) {
          const want = m.p[side];
          const h = m.hand(side);
          if (want.reach > 0.99) expect(h.distanceTo(new THREE.Vector3(want.hx, want.hy, want.hz)), `${side} at ${t.toFixed(1)}s`).toBeLessThan(0.06);
          // His head is an egg about 1.02 by 0.84 by 0.92, his hair a cap 1.27 round from just above his chin at the sides.
          const q = m.head.worldToLocal(h.clone());
          const egg = Math.hypot(q.x / 1.1, (q.y - 0.04) / 0.92, (q.z + 0.02) / 0.98);
          expect(egg, `${side} in his head at ${t.toFixed(1)}s`).toBeGreaterThan(1);
        }
      }
    });
});

describe("what he's holding touches what it should", () => {
  it("brush: the bristles are on his teeth the whole time he brushes", () => {
    for (let t = 0; t < 9.2; t += 0.05) {
      const m = at("brushing", "basin", t);
      const gap = m.tool(0, 0.52, -0.15).distanceTo(m.mouth);
      expect(gap, `${t.toFixed(2)}s`).toBeLessThan(0.24);
    }
  });
  it("brush: goes back and forth quickly, not in place", () => {
    const xs = Array.from({ length: 40 }, (_, i) => at("brushing", "basin", 2 + i * 0.02).tool(0, 0.52, 0).x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.12);
  });
  it("spoon: its bowl goes round inside the pan, then up to his lips", () => {
    for (let t = 0; t < 8; t += 0.2) {
      const m = at("cooking", "stove", t);
      const tip = m.tool(0, 0.84, 0);
      const pan = m.room(2.93, 1.3, -3.76);
      expect(Math.hypot(tip.x - pan.x, tip.z - pan.z), `${t.toFixed(1)}s`).toBeLessThan(0.26);
      expect(tip.y - pan.y).toBeGreaterThan(0.08);
      expect(tip.y - pan.y).toBeLessThan(0.25);
    }
    const taste = at("cooking", "stove", 10);
    expect(taste.tool(0, 0.84, 0).distanceTo(taste.mouth)).toBeLessThan(0.2);
  });
  it("mug: the rim meets his lips when he drinks", () => {
    for (const [key, station] of [["brewing", "brew"], ["coffee", "coffee"]] as const) {
      const m = at(key, station, 6.7);
      expect(Math.min(...[-0.15, 0.15].map((z) => m.tool(0, 0.14, z).distanceTo(m.mouth)))).toBeLessThan(0.2);
    }
  });
  it("fork: from the plate to his mouth", () => {
    const down = at("eating", "table", 0.6);
    const plate = down.room(-1.42, 1.36, -2.69);
    expect(down.tool(0, 0.56, 0).distanceTo(plate)).toBeLessThan(0.3);
    const up = at("eating", "table", 2.05);
    expect(up.tool(0, 0.56, 0).distanceTo(up.mouth)).toBeLessThan(0.15);
  });
  it("hammer: lands on the nail and comes up well clear of it", () => {
    let low = Infinity;
    let high = 0;
    for (let t = 0; t < 4.4; t += 0.02) {
      const m = at("woodworking", "bench", t);
      const face = m.tool(0, -0.52, 0.26);
      const gap = face.distanceTo(m.room(1.89, 1.41, -3.77));
      low = Math.min(low, gap);
      high = Math.max(high, gap);
    }
    expect(low).toBeLessThan(0.06);
    expect(high).toBeGreaterThan(0.5);
  });
  it("pen: writes on the board", () => {
    for (let t = 0; t < 6.2; t += 0.1) expect(at("whiteboard", "whiteboard", t).tool(0, 0.46, 0).x + STATION_DEFS.whiteboard.at[0], `${t.toFixed(1)}s`).toBeCloseTo(-4.31, 0.9);
  });
});

describe("going from one thing to the next", () => {
  it("starts a reach where it's going, so a hand never sweeps in from the floor", () => {
    const walk: Pose = poseFor("walking", 0, standAt("track"));
    const brush = poseFor("brushing", 0, standAt("basin"));
    const between = lerpPose(walk, brush, 0.3);
    expect(between.armR.reach).toBeCloseTo(0.3);
    expect(between.armR.hy).toBe(brush.armR.hy);
  });
});

// The camera stands where the station says (`view`), at the height it follows him from (RISE.room).
describe("Mini Josh's hands, from where you watch", () => {
  const seenFrom = (key: ActivityKey, station: StationKey, view: number) => {
    const ahead = new THREE.Vector3(...axes({ yaw: view, rise: 0.57 }).ahead);
    let clear = 0;
    for (const t of moments) {
      const m = at(key, station, t);
      const turn = new THREE.Matrix4().makeRotationY(STATION_DEFS[station].yaw + m.p.spin);
      const toCamera = ahead.clone().negate().applyMatrix4(turn.invert());
      const head = m.head.getWorldPosition(new THREE.Vector3());
      const free = (["armL", "armR"] as const).some((side) => {
        const from = m.hand(side).sub(head);
        const along = Math.max(0, -from.dot(toCamera));
        return from.addScaledVector(toCamera, along).length() > 0.95;
      });
      if (free) clear += 1;
    }
    return clear / moments.length;
  };
  for (const [key, station] of DOES.filter(([, s]) => STATION_DEFS[s].view !== undefined))
    it(`${key} (${station}): a hand shows past his head`, () => {
      expect(seenFrom(key, station, STATION_DEFS[station].view!)).toBeGreaterThan(0.8);
    });
});
