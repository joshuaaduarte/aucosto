// A small street map of where a stop was, so "Club K9?" can be checked at a
// glance: the stop's pin in the middle, Home's dot when it's in view, and a
// link that opens the spot in Maps. Plain OSM tiles placed with tile math (no
// map library), so it costs nothing on Today until a card shows.

import { offsetBetween, tilesAround } from "@/lib/map-tiles";

const HALF_W = 320; // wider than any card; overflow is clipped
const HALF_H = 64;
// What surely shows on a phone-width card.
const SEEN_W = 120;
const SEEN_H = 56;

export type SpotPoint = { latitude: number; longitude: number };

export function StopSpot({ spot, label, home }: { spot: SpotPoint; label: string; home?: SpotPoint | null }) {
  // Street level, zoomed out a step or two when that brings Home into view.
  const fits = (zoom: number) => {
    if (!home) return false;
    const at = offsetBetween(spot, home, zoom);
    return Math.abs(at.dx) <= SEEN_W && Math.abs(at.dy) <= SEEN_H;
  };
  const zoom = fits(17) ? 17 : fits(16) ? 16 : fits(15) ? 15 : 17;
  const tiles = tilesAround(spot.latitude, spot.longitude, zoom, HALF_W, HALF_H);
  const homeAt = home && fits(zoom) ? offsetBetween(spot, home, zoom) : null;
  const homeShown = homeAt && Math.hypot(homeAt.dx, homeAt.dy) > 12;
  const mapsUrl = `https://maps.apple.com/?ll=${spot.latitude.toFixed(6)},${spot.longitude.toFixed(6)}&q=${encodeURIComponent(label)}&z=18`;
  return (
    <a
      href={mapsUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} on a map. Opens in Maps.`}
      data-stop-spot
      className="relative mb-2 block h-32 overflow-hidden rounded-lg border"
      style={{ borderColor: "var(--border)", background: "var(--bg-page)" }}
    >
      {tiles.map((tile) => (
        // eslint-disable-next-line @next/next/no-img-element -- map tiles: fixed 256px squares from the tile server
        <img
          key={`${tile.x}-${tile.y}-${tile.dx}`}
          src={`https://tile.openstreetmap.org/${tile.z}/${tile.x}/${tile.y}.png`}
          alt=""
          width={256}
          height={256}
          loading="lazy"
          draggable={false}
          className="pointer-events-none absolute max-w-none select-none"
          style={{ left: `calc(50% + ${tile.dx}px)`, top: `calc(50% + ${tile.dy}px)`, width: 256, height: 256 }}
        />
      ))}
      {homeShown ? (
        <span
          aria-hidden
          className="absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[0.75rem]"
          style={{ left: `calc(50% + ${homeAt.dx}px)`, top: `calc(50% + ${homeAt.dy}px)`, background: "#fff", borderColor: "var(--border)" }}
        >
          🏠
        </span>
      ) : null}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px]"
        style={{ background: "var(--attention)", borderColor: "#fff", boxShadow: "0 0 0 1px rgba(0,0,0,.25), 0 0 0 10px rgba(183,121,31,.22)" }}
      />
      <span
        className="absolute right-1 top-1 rounded px-1.5 text-[0.625rem]"
        style={{ background: "rgba(255,255,255,.85)", color: "#333" }}
      >
        Open in Maps ↗
      </span>
      <span className="absolute bottom-0.5 left-1 text-[0.625rem]" style={{ color: "#555" }}>
        © OpenStreetMap
      </span>
    </a>
  );
}
