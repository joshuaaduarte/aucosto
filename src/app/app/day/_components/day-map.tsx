"use client";

// The day drawn on a map: each stop a round emoji pin in its activity's
// colour, joined in order by a line that draws itself once. Tap a pin to
// light up its row. Same tiles as the Places map; Leaflet loads only here.

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import { boundsFor } from "@/lib/places-map";
import { categoryColor } from "@/lib/time-categories";
import type { StopView } from "../_lib";

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function DayMap({ stops, active, onSelect }: { stops: StopView[]; active: string | null; onSelect: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const leafletRef = useRef<typeof L | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const select = useRef(onSelect);
  const latest = useRef({ stops, active });
  const fittedFor = useRef("");

  function draw() {
    const leaflet = leafletRef.current;
    const group = layer.current;
    const { stops: list, active: on } = latest.current;
    if (!leaflet || !group || !map.current) return;
    group.clearLayers();
    const key = list.map((stop) => stop.id).join();
    const fresh = key !== fittedFor.current;
    if (list.length > 1) {
      const line = leaflet
        .polyline(list.map((stop) => [stop.latitude, stop.longitude] as [number, number]), {
          color: "#DE6B2A",
          weight: 4,
          opacity: 0.75,
          lineJoin: "round",
          interactive: false,
        })
        .addTo(group);
      const path = line.getElement() as SVGPathElement | undefined;
      if (fresh && path && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        requestAnimationFrame(() => {
          const length = path.getTotalLength();
          path.style.strokeDasharray = `${length}`;
          path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: 1400, easing: "ease-in-out" }).onfinish = () => {
            path.style.strokeDasharray = "";
          };
        });
      }
    }
    // One pin per spot: coming home three times is still one house.
    const seen = new Set<string>();
    for (const stop of [...list].sort((a, b) => Number(b.id === on) - Number(a.id === on))) {
      const spot = `${stop.latitude.toFixed(3)},${stop.longitude.toFixed(3)}`;
      if (seen.has(spot)) continue;
      seen.add(spot);
      const big = stop.id === on;
      const size = big ? 42 : 32;
      const color = stop.status === "home" ? "#6F6B66" : categoryColor(stop.category);
      leaflet
        .marker([stop.latitude, stop.longitude], {
          keyboard: false,
          zIndexOffset: big ? 1000 : 0,
          icon: leaflet.divIcon({
            className: "",
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
            html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:#fff;border:3px solid ${color};box-shadow:0 2px 8px rgba(0,0,0,.28);font-size:${big ? 20 : 15}px">${escapeHtml(stop.emoji)}</span>`,
          }),
        })
        .bindTooltip(escapeHtml(stop.title), { direction: "top", offset: [0, -size / 2] })
        .on("click", () => select.current(stop.id))
        .addTo(group);
    }
    if (fresh) {
      const bounds = boundsFor(list);
      if (bounds) map.current.fitBounds(bounds, { maxZoom: 15, padding: [36, 36] });
      fittedFor.current = key;
    }
  }

  useEffect(() => {
    select.current = onSelect;
    latest.current = { stops, active };
    draw();
  });

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((leaflet) => {
      if (cancelled || !box.current || map.current) return;
      leafletRef.current = leaflet;
      const created = leaflet.map(box.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
      created.setView([37.5485, -121.9886], 12);
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        })
        .addTo(created);
      layer.current = leaflet.layerGroup().addTo(created);
      map.current = created;
      draw();
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // `draw` reads refs only.
  }, []);

  return (
    <div
      ref={box}
      className="h-[16rem] w-full overflow-hidden rounded-lg border sm:h-[20rem]"
      style={{ background: "var(--bg-tint-strong)", borderColor: "var(--border-soft)", zIndex: 0, position: "relative" }}
      role="img"
      aria-label={`Map of the day: ${stops.map((stop) => stop.title).join(", ")}`}
    />
  );
}
