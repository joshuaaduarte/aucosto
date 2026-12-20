// Web Mercator tile math for small static maps (a stop's spot on Today) that
// don't need a map library: which 256px tiles cover a box around a point, and
// where each sits relative to the point. Pure, tested.

export const TILE_SIZE = 256;

/** The point in world pixels at this zoom. */
export function worldPixel(latitude: number, longitude: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

export type PlacedTile = { x: number; y: number; z: number; dx: number; dy: number };

/**
 * Tiles covering a box `halfWidth` × `halfHeight` pixels each side of the
 * point. `dx` / `dy` = the tile's top-left corner minus the point, so a tile
 * drawn at (centre + dx, centre + dy) puts the point at the box's centre.
 */
export function tilesAround(
  latitude: number,
  longitude: number,
  zoom: number,
  halfWidth: number,
  halfHeight: number,
): PlacedTile[] {
  const point = worldPixel(latitude, longitude, zoom);
  const count = 2 ** zoom;
  const tiles: PlacedTile[] = [];
  const firstX = Math.floor((point.x - halfWidth) / TILE_SIZE);
  const lastX = Math.floor((point.x + halfWidth) / TILE_SIZE);
  const firstY = Math.max(0, Math.floor((point.y - halfHeight) / TILE_SIZE));
  const lastY = Math.min(count - 1, Math.floor((point.y + halfHeight) / TILE_SIZE));
  for (let ty = firstY; ty <= lastY; ty++) {
    for (let tx = firstX; tx <= lastX; tx++) {
      tiles.push({
        x: ((tx % count) + count) % count,
        y: ty,
        z: zoom,
        dx: Math.round(tx * TILE_SIZE - point.x),
        dy: Math.round(ty * TILE_SIZE - point.y),
      });
    }
  }
  return tiles;
}

/** Where another point lands relative to the centre point, in pixels. */
export function offsetBetween(
  center: { latitude: number; longitude: number },
  other: { latitude: number; longitude: number },
  zoom: number,
): { dx: number; dy: number } {
  const a = worldPixel(center.latitude, center.longitude, zoom);
  const b = worldPixel(other.latitude, other.longitude, zoom);
  return { dx: Math.round(b.x - a.x), dy: Math.round(b.y - a.y) };
}
