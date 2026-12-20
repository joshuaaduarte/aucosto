// Places an agent can save: name + address (looked up) or a spot, with
// notes such as hours or a mass schedule, watched by the phone or not.
// Coordinates are never echoed back to the agent.

import { geocodeAddress } from "@/lib/geocode";
import { savePlace, listSavedPlaces } from "@/lib/services/places";
import { MAX_SAVED_PLACES, watchedPlaces } from "@/lib/places-sync";
import { SavePlaceInput } from "./schemas";
import { err, err2, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

export async function previewSavePlace(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SavePlaceInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const input = parsed.data;
  const places = await listSavedPlaces(userId);
  const existing = places.find((place) => place.name.toLowerCase() === input.name.trim().toLowerCase()) ?? null;
  let latitude = input.latitude;
  let longitude = input.longitude;
  let found: string | null = null;
  // An address only places a NEW pin. An existing place keeps its pin (often
  // dropped on the spot, more exact than a street lookup); pass latitude and
  // longitude to move it.
  if ((latitude === undefined || longitude === undefined) && input.address && !existing) {
    const hit = await geocodeAddress(input.address);
    if (!hit) return err(`Couldn't find "${input.address}". Pass a fuller street address, or latitude and longitude.`);
    latitude = hit.latitude;
    longitude = hit.longitude;
    found = hit.label;
  }
  if (!existing && (latitude === undefined || longitude === undefined)) {
    return err("A new place needs an address (or latitude and longitude).");
  }
  const watch = input.watch ?? existing?.watch ?? false;
  const warnings: string[] = [];
  if (watch && !existing?.watch && watchedPlaces(places).length >= MAX_SAVED_PLACES) {
    return err(`The iPhone already watches ${MAX_SAVED_PLACES} places. Save with watch: false, or stop watching one in Places.`);
  }
  if (found) warnings.push(`Address matched: ${found}`);
  const parts = [
    existing ? `Update ${existing.name}` : `Save ${input.name.trim()}`,
    input.address ? `at ${input.address}` : null,
    input.notes !== undefined ? (input.notes ? "with notes" : "clearing notes") : null,
    watch ? "(the iPhone watches it)" : "(map and plans only, not watched)",
  ].filter(Boolean);
  return {
    ok: true,
    previewText: parts.join(" "),
    normalizedInput: { ...input, latitude, longitude, watch, id: existing?.id ?? null },
    warnings,
  };
}

export async function executeSavePlace(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  try {
    const place = await savePlace(userId, {
      id: typeof n.id === "string" ? n.id : null,
      name: String(n.name),
      latitude: typeof n.latitude === "number" ? n.latitude : undefined,
      longitude: typeof n.longitude === "number" ? n.longitude : undefined,
      radius: typeof n.radius === "number" ? n.radius : undefined,
      address: n.address === undefined ? undefined : (n.address as string | null),
      notes: n.notes === undefined ? undefined : (n.notes as string | null),
      startsLabel: n.startsLabel === undefined ? undefined : (n.startsLabel as string | null),
      watch: typeof n.watch === "boolean" ? n.watch : undefined,
    });
    return {
      ok: true,
      recordId: place.id,
      recordType: "Place",
      summary: `Saved ${place.name}${place.watch ? " (watched by the iPhone)" : ""}`,
    };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Couldn't save that place.");
  }
}
