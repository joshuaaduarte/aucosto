// Address → spot, server side, for agents saving a place by its address
// (the Places page searches from the browser instead). OpenStreetMap
// Nominatim: one request per save, identified by a generic app name as its
// usage policy asks. Returns null when nothing is found or the call fails.

import "server-only";
import { parseAddressResults, type AddressResult } from "@/lib/places-map";

export async function geocodeAddress(address: string): Promise<AddressResult | null> {
  const q = address.trim();
  if (!q) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "aucosto-personal-app/1.0" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return parseAddressResults(await response.json(), 1)[0] ?? null;
  } catch {
    return null;
  }
}
