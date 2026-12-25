"use client";

// The Places page body: map + add/edit form. Places are stored in Aucosto
// (services/places.ts), so this works the same on a laptop and in the
// iPhone app; in the app, a save also asks the phone to pick the change up
// right away (otherwise it does on its next sync).

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { isHomePlace } from "@/lib/location-visits";
import {
  DEFAULT_RADIUS_M,
  MAX_RADIUS_M,
  MIN_RADIUS_M,
  RADIUS_STEP_M,
  clampRadius,
  parseAddressResults,
  radiusWords,
  type AddressResult,
  type MapPoint,
} from "@/lib/places-map";
import { MAX_SAVED_PLACES, type SavedPlaceRecord } from "@/lib/places-sync";
import { Card, EmptyState, FoldChevron, SectionLabel, SegmentedButtons } from "@/components/ui";
import { removePlaceAction, savePlaceAction } from "../actions";
import { PlacesMap, type MapLayer } from "./places-map";

const QUICK_NAMES = ["Home", "Office", "Gym"];

/** Ask the iPhone app (if this is it) to fetch the new list now. */
async function nudgePhone() {
  try {
    const { getBridge } = await import("@/lib/native/bridge");
    await getBridge()?.syncPlaces();
  } catch {
    // Older app build or not the app: the phone catches up on its next sync.
  }
}

export function PlacesBoard({ places }: { places: SavedPlaceRecord[] }) {
  const router = useRouter();
  const [layer, setLayer] = useState<MapLayer>("street");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MapPoint | null>(null);
  const [radius, setRadius] = useState(DEFAULT_RADIUS_M);
  const [focus, setFocus] = useState<MapPoint | null>(null);
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [watch, setWatch] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AddressResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const draftCircle = useMemo(() => (draft ? { ...draft, radius } : null), [draft, radius]);
  const editing = places.find((place) => place.id === editingId) ?? null;
  const watchedCount = places.filter((place) => place.watch).length;
  const full = watch && !editing?.watch && watchedCount >= MAX_SAVED_PLACES;

  function reset() {
    setEditingId(null);
    setDraft(null);
    setName("");
    setStarts("");
    setAddress("");
    setNotes("");
    setWatch(true);
    setRadius(DEFAULT_RADIUS_M);
  }

  function pick(point: MapPoint) {
    setDraft(point);
    setMessage(null);
  }

  function select(id: string) {
    const place = places.find((item) => item.id === id);
    if (!place) return;
    setEditingId(place.id);
    setDraft({ latitude: place.latitude, longitude: place.longitude });
    setRadius(place.radius);
    setName(place.name);
    setStarts(place.startsLabel ?? "");
    setAddress(place.address ?? "");
    setNotes(place.notes ?? "");
    setWatch(place.watch);
    setFocus({ latitude: place.latitude, longitude: place.longitude });
    setMessage(null);
  }

  function useHere() {
    if (!("geolocation" in navigator)) {
      setMessage("This browser can't tell where you are. Tap the map instead.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setDraft(point);
        setFocus(point);
        if (!editingId) setRadius(clampRadius(Math.max(DEFAULT_RADIUS_M, position.coords.accuracy * 1.5)));
        setBusy(false);
      },
      () => {
        setMessage("Couldn't get where you are. Tap the map instead.");
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setMessage(null);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      const found = parseAddressResults(await response.json());
      setResults(found);
      if (found.length === 0) setMessage("Nothing found. Try a street address.");
    } catch {
      setMessage("Search didn't work. Tap the map instead.");
    } finally {
      setBusy(false);
    }
  }

  function chooseResult(result: AddressResult) {
    setDraft(result);
    setFocus({ latitude: result.latitude, longitude: result.longitude });
    if (!name.trim()) setName(result.short);
    setAddress(result.label);
    setResults([]);
    setQuery("");
  }

  async function save() {
    if (!draft) return setMessage("Drop a pin first: tap the map, search, or use where you are.");
    const placeName = name.trim();
    if (!placeName) return setMessage("Give the place a name first.");
    setBusy(true);
    const result = await savePlaceAction({
      id: editingId,
      name: placeName,
      latitude: draft.latitude,
      longitude: draft.longitude,
      radius,
      startsLabel: isHomePlace(placeName) ? null : starts.trim() || null,
      address: address.trim() || null,
      notes: notes.trim() || null,
      watch,
    });
    setBusy(false);
    if (!result.ok) return setMessage(result.error);
    setMessage(`Saved ${placeName}.`);
    reset();
    router.refresh();
    void nudgePhone();
  }

  async function remove(place: SavedPlaceRecord) {
    setBusy(true);
    const result = await removePlaceAction(place.id);
    setBusy(false);
    if (!result.ok) return setMessage(result.error);
    setMessage(`Removed ${place.name}.`);
    if (editingId === place.id) reset();
    router.refresh();
    void nudgePhone();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <SegmentedButtons
            aria-label="Map style"
            value={layer}
            onChange={setLayer}
            options={[
              { value: "street", label: "Street" },
              { value: "satellite", label: "Satellite" },
            ]}
          />
          <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" disabled={busy} onClick={useHere}>
            Use where I am
          </button>
        </div>
        <PlacesMap
          places={places}
          draft={draftCircle}
          layer={layer}
          focus={focus}
          onPick={pick}
          onSelect={select}
          hiddenId={editingId}
        />
        <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          A phone can tell which building you&apos;re in, not which room. Circles start at {MIN_RADIUS_M} m because the
          iPhone notices an arrival only once you&apos;re well inside.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>{editing ? `Edit ${editing.name}` : "Add a place"}</SectionLabel>
            {editing ? (
              <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={reset}>
                Cancel
              </button>
            ) : null}
          </div>
          <form className="mt-2 flex gap-1.5" onSubmit={search}>
            <input
              className="field min-w-0 flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search an address"
              aria-label="Search an address"
            />
            <button type="submit" className="btn-ghost shrink-0" disabled={busy || !query.trim()}>
              Find
            </button>
          </form>
          {results.length > 0 ? (
            <ul className="mt-1 flex flex-col">
              {results.map((result) => (
                <li key={`${result.latitude},${result.longitude}`}>
                  <button
                    type="button"
                    className="w-full truncate rounded-md px-2 py-1.5 text-left text-[0.8125rem]"
                    style={{ color: "var(--text)" }}
                    onClick={() => chooseResult(result)}
                  >
                    {result.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <p className="mt-3 text-[0.8125rem]" style={{ color: draft ? "var(--text)" : "var(--text-muted)" }}>
            {draft ? "Pin dropped. Drag it or tap elsewhere to move it." : "Or tap the map to drop a pin."}
          </p>

          {editing ? null : (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK_NAMES.filter(
                (quick) => !places.some((place) => place.name.toLowerCase() === quick.toLowerCase()),
              ).map((quick) => (
                <button
                  key={quick}
                  type="button"
                  className="btn-ghost h-8 px-2.5 text-[0.75rem]"
                  onClick={() => setName(quick)}
                >
                  {quick}
                </button>
              ))}
            </div>
          )}
          <input
            className="field mt-2"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            maxLength={60}
            aria-label="Place name"
          />
          <details className="group mt-3" key={editingId ?? "new"} open={Boolean(editing)}>
            <summary
              className="flex cursor-pointer list-none items-center gap-1.5 text-[0.8125rem] font-medium"
              style={{ color: "var(--text-muted)" }}
            >
              What arriving starts, address, notes, size <FoldChevron />
            </summary>
            {isHomePlace(name.trim()) ? null : (
              <input
                className="field mt-2"
                value={starts}
                onChange={(event) => setStarts(event.target.value)}
                placeholder="When I arrive with nothing planned, start… (optional)"
                maxLength={120}
                aria-label="What arriving starts"
              />
            )}

            <input
              className="field mt-2"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Address (optional)"
              maxLength={200}
              aria-label="Address"
            />
            <textarea
              className="field mt-2 min-h-[4.5rem]"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Notes: hours, schedules, anything useful (e.g. Sunday mass 7:15, 9:00, 11:00)"
              maxLength={1000}
              aria-label="Notes"
            />
            <label className="mt-3 flex items-start gap-2 text-[0.8125rem]" style={{ color: "var(--text)" }}>
              <input type="checkbox" className="mt-0.5" checked={watch} onChange={(event) => setWatch(event.target.checked)} />
              <span>
                The iPhone watches it
                <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  Arriving and leaving start and stop timers. Off keeps it on the map and in drive times only (the iPhone
                  can watch {MAX_SAVED_PLACES}).
                </span>
              </span>
            </label>

            <label className="mt-3 block text-[0.8125rem]" style={{ color: "var(--text)" }}>
              Size: {radius} m · <span style={{ color: "var(--text-muted)" }}>{radiusWords(radius)}</span>
              <input
                type="range"
                className="mt-1 w-full"
                min={MIN_RADIUS_M}
                max={MAX_RADIUS_M}
                step={RADIUS_STEP_M}
                value={radius}
                onChange={(event) => setRadius(clampRadius(Number(event.target.value)))}
                aria-label="Place size in metres"
              />
            </label>
          </details>

          <button type="button" className="btn-ink mt-3" disabled={busy || !draft || !name.trim() || full} onClick={save}>
            {editing ? "Save changes" : "Save place"}
          </button>
          {full ? (
            <p className="mt-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              The iPhone already watches {MAX_SAVED_PLACES} places. Untick the box to keep this one on the map only.
            </p>
          ) : null}
          {message ? (
            <p className="mt-2 text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
              {message}
            </p>
          ) : null}
        </Card>

        <Card className={places.length > 0 ? "order-first" : ""}>
          <SectionLabel>Saved</SectionLabel>
          {places.length === 0 ? (
            <EmptyState title="No places yet" body="Add Home first: walks from home count as Arlo's." />
          ) : (
            <ul className="mt-1 flex flex-col">
              {places.map((place) => (
                <li key={place.id} className="flex items-center justify-between gap-3 py-1.5">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left text-[0.875rem]"
                    style={{ color: "var(--text)" }}
                    onClick={() => select(place.id)}
                  >
                    {place.name}
                    <span style={{ color: "var(--text-faint)" }}>
                      {" · "}
                      {!place.watch
                        ? "map only"
                        : isHomePlace(place.name)
                          ? "starts nothing"
                          : place.startsLabel
                            ? `starts ${place.startsLabel}`
                            : "starts your planned block"}
                    </span>
                    {place.notes ? (
                      <span className="block truncate text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                        {place.notes}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost h-8 shrink-0 px-2.5 text-[0.75rem]"
                    disabled={busy}
                    onClick={() => remove(place)}
                    aria-label={`Remove ${place.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
