import { describe, expect, it } from "vitest";
import { add, axes, between, depthOf, eye, floorAt, foldsAway, FOV, hold, HOME_BOUNDS, NEAREST, orbit, placeFor, ray, slide, twist, behindWall, wallsOf, zoom, type Vec, type View } from "@/lib/mini-me-camera";

const usual: View = { look: [0.2, 1.9, 0], far: 25, yaw: 0, rise: 0.57 };
const shape = 1.6;
/** Where a point shows on the picture. */
const seen = (view: View, p: Vec) => {
  const { right, up } = axes(view);
  const v = add(p, eye(view), -1);
  const d = depthOf(view, p);
  const half = Math.tan((FOV * Math.PI) / 360);
  const by = (a: Vec) => (v[0] * a[0] + v[1] * a[1] + v[2] * a[2]) / (d * half);
  return [by(right) / shape, by(up)] as const;
};
const views: View[] = [usual, { look: [-9, 0.4, -6], far: 60, yaw: 2.4, rise: 0.1 }, { look: [1, 5, -8], far: 8, yaw: -3, rise: 1.5 }];

describe("moving the 3D view", () => {
  it("keeps what you grab under the cursor while sliding", () => {
    for (const view of views) {
      const p = add(eye(view), ray(view, 0.3, -0.4, shape), 14);
      const next = slide(view, 0.2, -0.1, depthOf(view, p));
      const [x, y] = seen(next, p);
      // Shares of the height: across, the picture is `shape` times as wide.
      expect(x).toBeCloseTo(0.3 + (0.2 * 2) / shape, 6);
      expect(y).toBeCloseTo(-0.4 - 0.2, 6);
    }
  });

  it("keeps what you zoom at under the cursor, in and out", () => {
    for (const view of views) {
      const p = add(eye(view), ray(view, -0.6, 0.5, shape), 20);
      for (const times of [0.5, 0.9, 1.4]) {
        const next = zoom(view, times, p, 90);
        const [x, y] = seen(next, p);
        expect(x).toBeCloseTo(-0.6, 6);
        expect(y).toBeCloseTo(0.5, 6);
        expect(depthOf(next, p)).toBeCloseTo(20 * times, 6);
        expect([next.yaw, next.rise]).toEqual([view.yaw, view.rise]);
      }
    }
  });

  it("stops zooming at the ends without a jump", () => {
    const p: Vec = [0, 1, 0];
    let view = usual;
    for (let i = 0; i < 60; i += 1) view = zoom(view, 0.8, p, 90);
    expect(depthOf(view, p)).toBeCloseTo(NEAREST, 6);
    for (let i = 0; i < 60; i += 1) view = zoom(view, 1.3, p, 90);
    expect(depthOf(view, p)).toBeCloseTo(90, 4);
  });

  it("turns all the way round what's looked at, never under the floor", () => {
    let view = usual;
    for (let i = 0; i < 40; i += 1) view = orbit(view, 0.3, -0.2);
    expect(view.yaw).toBeCloseTo(12, 6);
    expect(view.look).toEqual(usual.look);
    expect(eye(view)[1]).toBeGreaterThan(view.look[1]);
    expect(orbit(usual, 0, 9).rise).toBeLessThan(Math.PI / 2);
  });

  it("twists round what's between two fingers", () => {
    const p: Vec = [3, 0, 2];
    const next = twist(usual, 0.7, p);
    seen(next, p).forEach((v, i) => expect(v).toBeCloseTo(seen(usual, p)[i]!, 6));
  });

  it("glides the short way round", () => {
    const from = { ...usual, yaw: Math.PI * 2 - 0.2 };
    expect(between(from, usual, 0.5).yaw).toBeCloseTo(Math.PI * 2 - 0.1, 6);
    expect(between(usual, { ...usual, far: 100 }, 0.5).far).toBeCloseTo(50, 6);
  });

  it("keeps the home in reach", () => {
    expect(hold({ ...usual, look: [500, -40, 0] }, HOME_BOUNDS, usual).look).toEqual([9, -1, 0]);
    // Already outside after a zoom: no pull back, only no further.
    const out = { ...usual, look: [0, 14, 0] as Vec };
    expect(hold({ ...out, look: [1, 13, 0] }, HOME_BOUNDS, out).look).toEqual([1, 13, 0]);
    expect(hold({ ...out, look: [1, 16, 0] }, HOME_BOUNDS, out).look).toEqual([1, 14, 0]);
  });
});

describe("the place round the view", () => {
  it("finds the room under a line of sight", () => {
    const down: Vec = [0, -1, 0];
    expect(floorAt([0, 30, 0], down)?.room).toBe("living");
    expect(floorAt([0, 30, -8], down)?.room).toBe("loft");
    expect(floorAt([0, 30, -8], down, "loft")?.room).toBe("kitchen");
    expect(floorAt([-10, 30, 0], down)?.room).toBe("bedroom");
    expect(floorAt([-7.8, 30, -9], down)?.room).toBe("bath");
    expect(floorAt([40, 30, 0], down)).toBeNull();
  });

  it("folds only what's between you and the room", () => {
    const hidden = (view: View) => wallsOf("living").map((wall) => behindWall("living", wall, eye(view)));
    expect(hidden(usual)).toEqual([false, false]);
    expect(hidden({ ...usual, yaw: Math.PI })).toEqual([true, true]);
    // From the usual side the loft shows over the living room; from behind it's in the way.
    expect(foldsAway("living", "loft", 0)).toBe(false);
    expect(foldsAway("living", "loft", Math.PI)).toBe(true);
    expect(foldsAway("kitchen", "living", 0)).toBe(false);
  });

  it("goes into rooms and out to the home with room to spare between the two", () => {
    const distance = { room: 25, home: 56 };
    expect(placeFor("living", 30, "living", distance)).toBe("living");
    expect(placeFor("living", 45, "living", distance)).toBe("home");
    expect(placeFor("home", 36, "bedroom", distance)).toBe("home");
    expect(placeFor("home", 30, "bedroom", distance)).toBe("bedroom");
    // Between two rooms, or past the edge, you stay where you were.
    expect(placeFor("bath", 25, null, distance)).toBe("bath");
  });
});
