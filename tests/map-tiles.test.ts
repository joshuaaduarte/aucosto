import { describe, expect, it } from "vitest";
import { offsetBetween, tilesAround, TILE_SIZE, worldPixel } from "@/lib/map-tiles";

describe("worldPixel", () => {
  it("puts 0,0 in the middle of the world", () => {
    expect(worldPixel(0, 0, 0)).toEqual({ x: 128, y: 128 });
  });
  it("matches the known tile for Fremont at zoom 17", () => {
    const p = worldPixel(37.5485, -121.9886, 17);
    expect(Math.floor(p.x / TILE_SIZE)).toBe(21121);
    expect(Math.floor(p.y / TILE_SIZE)).toBe(50766);
  });
});

describe("tilesAround", () => {
  it("covers the whole box with the point at the centre", () => {
    const tiles = tilesAround(37.5485, -121.9886, 17, 300, 70);
    expect(tiles.length).toBeGreaterThanOrEqual(3);
    // Every pixel of the box falls in some tile.
    for (const [x, y] of [[-300, -70], [299, 69], [0, 0], [-300, 69], [299, -70]] as const) {
      expect(tiles.some((t) => x >= t.dx && x < t.dx + TILE_SIZE && y >= t.dy && y < t.dy + TILE_SIZE)).toBe(true);
    }
  });
  it("wraps x across the date line", () => {
    const tiles = tilesAround(0, 179.999, 2, 200, 10);
    expect(tiles.every((t) => t.x >= 0 && t.x < 4)).toBe(true);
  });
});

describe("offsetBetween", () => {
  it("is zero for the same point and grows east and south", () => {
    const c = { latitude: 37.5, longitude: -122 };
    expect(offsetBetween(c, c, 17)).toEqual({ dx: 0, dy: 0 });
    const o = offsetBetween(c, { latitude: 37.499, longitude: -121.999 }, 17);
    expect(o.dx).toBeGreaterThan(0);
    expect(o.dy).toBeGreaterThan(0);
  });
});
