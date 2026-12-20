// Pure rules for the Places map (src/app/app/places/): how big a saved
// place's circle can be, how to describe that size in plain words, and how
// to read an address search result. No DB, no Leaflet; tested in
// tests/places-map.test.ts.
//
// Why the circle has a floor: an iPhone notices arrivals from cell, Wi-Fi
// and GPS, and in practice reports a crossing only once you're 100–200 m
// past the edge, worse indoors. A circle under ~100 m doesn't make arrivals
// tighter, it only makes them miss. Rooms inside a home need a tap (an NFC
// sticker running a Shortcut), not a circle.

export const MIN_RADIUS_M = 100;
export const MAX_RADIUS_M = 400;
export const DEFAULT_RADIUS_M = 150;
export const RADIUS_STEP_M = 25;

export type MapPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  /** What arriving starts, shown under the name. */
  startsLabel?: string | null;
  /** Watched by the iPhone; map-only places get a dashed circle. */
  watch?: boolean;
};

export type MapPoint = { latitude: number; longitude: number };

export function clampRadius(meters: number): number {
  if (!Number.isFinite(meters)) return DEFAULT_RADIUS_M;
  const stepped = Math.round(meters / RADIUS_STEP_M) * RADIUS_STEP_M;
  return Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, stepped));
}

/** "About a building", "About a block", … for the size slider. */
export function radiusWords(meters: number): string {
  const r = clampRadius(meters);
  if (r <= 125) return "About one building";
  if (r <= 200) return "A building and its lot";
  if (r <= 300) return "About a block";
  return "A few blocks";
}

export function isValidPoint(point: Partial<MapPoint> | null | undefined): point is MapPoint {
  if (!point) return false;
  const { latitude, longitude } = point;
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

export type AddressResult = MapPoint & { label: string; short: string };

/**
 * Reads OpenStreetMap Nominatim `format=jsonv2` search results into points
 * with a full label and a short name to offer as the place's name.
 */
export function parseAddressResults(raw: unknown, limit = 5): AddressResult[] {
  if (!Array.isArray(raw)) return [];
  const out: AddressResult[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const latitude = Number(record.lat);
    const longitude = Number(record.lon);
    if (!isValidPoint({ latitude, longitude })) continue;
    const label = typeof record.display_name === "string" ? record.display_name.trim() : "";
    if (!label) continue;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const short = name || (label.split(",")[0] ?? label).trim();
    out.push({ latitude, longitude, label, short });
    if (out.length >= limit) break;
  }
  return out;
}

/** Map bounds that show every place (or null with none), padded a little. */
export function boundsFor(points: MapPoint[]): [[number, number], [number, number]] | null {
  const valid = points.filter(isValidPoint);
  if (valid.length === 0) return null;
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of valid) {
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
    west = Math.min(west, p.longitude);
    east = Math.max(east, p.longitude);
  }
  // A single place (or places a few metres apart) still gets a street-level view.
  const pad = Math.max(0.003, (north - south) * 0.15, (east - west) * 0.15);
  return [
    [south - pad, west - pad],
    [north + pad, east + pad],
  ];
}
