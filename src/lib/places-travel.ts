// Drive times between saved places, and whether a day's plan leaves room
// for them (Josh, 2026-12-20: "when we plan out these days, they should be
// factoring my commute time"). Pure; tested in tests/places-travel.test.ts.
//
// No routing service: a drive is estimated from the straight-line distance
// with a detour factor and a speed that grows with distance (side streets
// for short hops, freeway for long ones), plus a few minutes to park.
// Rounded up to 5 minutes and always labelled an estimate.

import { metersBetween } from "@/lib/place-suggestions";
import { isHomePlace } from "@/lib/location-visits";
import type { SavedPlaceRecord } from "@/lib/places-sync";

const DETOUR = 1.35;
const PARK_MINUTES = 4;

export type Spot = { latitude: number; longitude: number };

/** Estimated minutes to drive from a to b (0 for the same spot). */
export function driveMinutes(a: Spot, b: Spot): number {
  const km = (metersBetween(a, b) * DETOUR) / 1000;
  if (km < 0.3) return 0;
  const kmh = km < 3 ? 25 : km < 15 ? 40 : km < 40 ? 60 : 75;
  const minutes = (km / kmh) * 60 + PARK_MINUTES;
  return Math.ceil(minutes / 5) * 5;
}

export function driveMiles(a: Spot, b: Spot): number {
  return Math.round(((metersBetween(a, b) * DETOUR) / 1609.34) * 10) / 10;
}

/** Every ordered pair of places with a drive estimate (for agents planning a day). */
export function driveTable(places: SavedPlaceRecord[]): Array<{ from: string; to: string; minutes: number; miles: number }> {
  const out: Array<{ from: string; to: string; minutes: number; miles: number }> = [];
  for (const from of places) {
    for (const to of places) {
      if (from.id === to.id) continue;
      out.push({ from: from.name, to: to.name, minutes: driveMinutes(from, to), miles: driveMiles(from, to) });
    }
  }
  return out;
}

const norm = (text: string) =>
  text
    .toLowerCase()
    .replace(/\b(saint|st)\.?\s+/g, "st ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The saved place a block's location (or title) points at: its name or
 * street address appears in it ("Mass at St. Edward" → "St. Edward").
 * Longest name wins so "Office" doesn't beat "Office gym".
 */
export function matchPlace(text: string | null | undefined, places: SavedPlaceRecord[]): SavedPlaceRecord | null {
  if (!text?.trim()) return null;
  const haystack = ` ${norm(text)} `;
  let best: SavedPlaceRecord | null = null;
  let bestLength = 0;
  for (const place of places) {
    const keys = [place.name, place.address?.split(",")[0] ?? ""].map(norm).filter((key) => key.length >= 3);
    for (const key of keys) {
      if (haystack.includes(` ${key} `) && key.length > bestLength) {
        best = place;
        bestLength = key.length;
      }
    }
  }
  return best;
}

export type TravelBlock = { title: string; startsAt: Date; endsAt: Date; location?: string | null };

export type TravelNote = { line: string; from: string; to: string; minutes: number; gapMinutes: number };

function clock(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/**
 * Back-to-back blocks at different places with less time between them than
 * the drive. A block's place comes from its location, else its title; a
 * block that names no place counts as Home when Home is saved (most of the
 * day happens there), and is skipped otherwise.
 */
export function travelNotes(blocks: readonly TravelBlock[], places: SavedPlaceRecord[]): TravelNote[] {
  if (places.length === 0) return [];
  const home = places.find((place) => isHomePlace(place.name)) ?? null;
  const sorted = blocks
    .filter((b) => b.endsAt.getTime() > b.startsAt.getTime())
    .slice()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const placeOf = (block: TravelBlock) => matchPlace(block.location, places) ?? matchPlace(block.title, places) ?? home;
  const notes: TravelNote[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const block = sorted[i]!;
    const next = sorted[i + 1]!;
    const from = placeOf(block);
    const to = placeOf(next);
    if (!from || !to || from.id === to.id) continue;
    const minutes = driveMinutes(from, to);
    const gapMinutes = Math.round((next.startsAt.getTime() - block.endsAt.getTime()) / 60_000);
    if (minutes === 0 || gapMinutes >= minutes) continue;
    const leaveBy = new Date(next.startsAt.getTime() - minutes * 60_000);
    notes.push({
      from: from.name,
      to: to.name,
      minutes,
      gapMinutes,
      line:
        gapMinutes <= 0
          ? `${next.title} at ${clock(next.startsAt)} leaves no time to drive from ${from.name} to ${to.name} (about ${minutes} min). Leave by ${clock(leaveBy)}.`
          : `Only ${gapMinutes} min between ${block.title} and ${next.title}; the drive from ${from.name} to ${to.name} is about ${minutes}. Leave by ${clock(leaveBy)}.`,
    });
  }
  return notes;
}
