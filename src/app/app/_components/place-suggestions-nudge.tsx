"use client";

// One line on Today, inside the iPhone app only, when the phone has found
// places worth saving (Home after a night, Work after a workday, spots you
// keep going back to). Worked out on the phone from the stays iOS noticed
// (src/lib/place-suggestions.ts); nothing is sent to the server. Links to
// Settings → This iPhone → Places, where each one is added with a tap.

import { useEffect, useState } from "react";
import Link from "next/link";
import { suggestPlaces } from "@/lib/place-suggestions";

type NativeWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean } };

const DISMISSED_KEY = "aucosto.places.dismissed";

export function PlaceSuggestionsNudge() {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    if (!(window as NativeWindow).Capacitor?.isNativePlatform?.()) return;
    let cancelled = false;
    void (async () => {
      try {
        const { getBridge } = await import("@/lib/native/bridge");
        const bridge = getBridge();
        if (!bridge) return;
        const places = await bridge.placesStatus();
        if (places.status !== "always") return;
        const { visits } = await bridge.placeVisits();
        let dismissed: string[] = [];
        try {
          dismissed = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[];
        } catch {
          dismissed = [];
        }
        const found = suggestPlaces({
          stays: visits.map((visit) => ({
            latitude: visit.latitude,
            longitude: visit.longitude,
            arrivedAt: new Date(visit.arrivedAt),
            departedAt: visit.departedAt ? new Date(visit.departedAt) : null,
            saved: visit.saved,
          })),
          now: new Date(),
          savedNames: places.places.map((place) => place.name),
          dismissed,
          limit: Math.max(0, Math.min(5, places.max - places.places.length)),
        });
        if (!cancelled) setNames(found.map((item) => item.name ?? "a place you go to"));
      } catch {
        // An older app build has no places: show nothing.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (names.length === 0) return null;
  const known = names.filter((name) => name === "Home" || name === "Work");
  const others = names.length - known.length;
  const what = [...known, ...(others > 0 ? [others === 1 ? "a place you go to" : `${others} places you go to`] : [])];
  const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what.at(-1)}` : what[0];

  return (
    <Link
      href="/app/settings#iphone"
      className="fade-in-delay-1 flex items-center justify-between gap-3 rounded-lg border px-4 py-3"
      style={{ background: "var(--bg-page)", borderColor: "var(--border-faint)" }}
    >
      <span className="min-w-0 text-[0.875rem]" style={{ color: "var(--text)" }}>
        Your phone found {list}. Save {names.length === 1 ? "it" : "them"} so timers start and stop by themselves.
      </span>
      <span className="shrink-0 text-[0.8125rem] font-medium" style={{ color: "var(--text-muted)" }}>
        Review
      </span>
    </Link>
  );
}
