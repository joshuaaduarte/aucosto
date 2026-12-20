"use client";

// The map on the Places page: every saved place as a pin with its circle,
// plus the one being added (a pin you drop by tapping, drag to move).
// Street view from OpenStreetMap, satellite from Esri World Imagery, so you
// can see which building the circle covers. Leaflet loads only on this page.

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import { boundsFor, type MapPlace, type MapPoint } from "@/lib/places-map";
import { categoryColor } from "@/lib/time-categories";

export type MapLayer = "street" | "satellite";

const TILES: Record<MapLayer, { url: string; attribution: string; maxZoom: number }> = {
  street: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Imagery &copy; Esri",
    maxZoom: 19,
  },
};

// Fremont, until the first place or "where I am" gives a better centre.
const FALLBACK_CENTER: [number, number] = [37.5485, -121.9886];

function pinIcon(leaflet: typeof L, color: string, draft: boolean) {
  const size = draft ? 22 : 16;
  return leaflet.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:3px solid white;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
  });
}

export function PlacesMap({
  places,
  draft,
  layer,
  focus,
  onPick,
  onSelect,
  hiddenId,
  className,
}: {
  places: MapPlace[];
  /** The place being added: pin + circle, draggable. */
  draft: (MapPoint & { radius: number }) | null;
  layer: MapLayer;
  /** Pan here when it changes (a search result, "where I am"). */
  focus: MapPoint | null;
  /** Tap on the map or drag of the draft pin. */
  onPick: (point: MapPoint) => void;
  /** Tap on a saved place's pin. */
  onSelect?: (id: string) => void;
  /** A saved place being edited: drawn as the draft instead. */
  hiddenId?: string | null;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const placeLayer = useRef<L.LayerGroup | null>(null);
  const draftLayer = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPick);
  const onSelectRef = useRef(onSelect);
  const fitted = useRef(false);
  const latest = useRef({ places, draft, layer, focus, hiddenId });

  useEffect(() => {
    onPickRef.current = onPick;
    onSelectRef.current = onSelect;
  }, [onPick, onSelect]);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((leaflet) => {
      if (cancelled || !box.current || map.current) return;
      leafletRef.current = leaflet;
      const created = leaflet.map(box.current, { zoomControl: true, attributionControl: true });
      created.setView(FALLBACK_CENTER, 13);
      created.on("click", (event: L.LeafletMouseEvent) =>
        onPickRef.current({ latitude: event.latlng.lat, longitude: event.latlng.lng }),
      );
      placeLayer.current = leaflet.layerGroup().addTo(created);
      draftLayer.current = leaflet.layerGroup().addTo(created);
      map.current = created;
      const { places: p, draft: d, layer: l, focus: f } = latest.current;
      drawTiles(l);
      drawPlaces(p);
      drawDraft(d);
      if (f) created.setView([f.latitude, f.longitude], 17);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // Drawing helpers read refs only.
  }, []);

  function drawTiles(next: MapLayer) {
    const leaflet = leafletRef.current;
    if (!leaflet || !map.current) return;
    tiles.current?.remove();
    const spec = TILES[next];
    tiles.current = leaflet
      .tileLayer(spec.url, { attribution: spec.attribution, maxZoom: spec.maxZoom })
      .addTo(map.current);
  }

  function drawPlaces(next: MapPlace[]) {
    const leaflet = leafletRef.current;
    const group = placeLayer.current;
    if (!leaflet || !group || !map.current) return;
    group.clearLayers();
    for (const place of next) {
      if (place.id === latest.current.hiddenId) continue;
      const color = categoryColor(place.name);
      leaflet
        .circle([place.latitude, place.longitude], {
          radius: place.radius,
          color,
          weight: 2,
          dashArray: place.watch === false ? "2 6" : undefined,
          fillColor: color,
          fillOpacity: place.watch === false ? 0.05 : 0.15,
          interactive: false,
        })
        .addTo(group);
      leaflet
        .marker([place.latitude, place.longitude], { icon: pinIcon(leaflet, color, false), keyboard: false })
        .bindTooltip(place.name, { permanent: true, direction: "top", offset: [0, -8] })
        .on("click", () => onSelectRef.current?.(place.id))
        .addTo(group);
    }
    if (!fitted.current && !latest.current.focus) {
      const bounds = boundsFor(next);
      if (bounds) {
        map.current.fitBounds(bounds, { maxZoom: 17, padding: [40, 40] });
        fitted.current = true;
      }
    }
  }

  function drawDraft(next: (MapPoint & { radius: number }) | null) {
    const leaflet = leafletRef.current;
    const group = draftLayer.current;
    if (!leaflet || !group) return;
    group.clearLayers();
    if (!next) return;
    const color = "#2563eb";
    leaflet
      .circle([next.latitude, next.longitude], {
        radius: next.radius,
        color,
        weight: 2,
        dashArray: "6 4",
        fillColor: color,
        fillOpacity: 0.12,
        interactive: false,
      })
      .addTo(group);
    const marker = leaflet
      .marker([next.latitude, next.longitude], { icon: pinIcon(leaflet, color, true), draggable: true })
      .addTo(group);
    marker.on("dragend", () => {
      const at = marker.getLatLng();
      onPickRef.current({ latitude: at.lat, longitude: at.lng });
    });
  }

  useEffect(() => {
    latest.current = { places, draft, layer, focus, hiddenId };
  });
  useEffect(() => drawTiles(layer), [layer]);
  useEffect(() => {
    latest.current.hiddenId = hiddenId;
    drawPlaces(places);
  }, [places, hiddenId]);
  useEffect(() => drawDraft(draft), [draft]);
  useEffect(() => {
    if (focus && map.current) map.current.setView([focus.latitude, focus.longitude], 17);
  }, [focus]);

  return (
    <div
      ref={box}
      className={className ?? "h-[22rem] w-full overflow-hidden rounded-xl sm:h-[28rem]"}
      style={{ background: "var(--surface-muted, #e5e7eb)", zIndex: 0, position: "relative" }}
      role="application"
      aria-label="Map of your places. Tap to drop a pin."
    />
  );
}
