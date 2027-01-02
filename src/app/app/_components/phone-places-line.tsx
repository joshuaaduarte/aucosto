"use client";

// One line under Time → Phone, inside the iPhone app only: which saved
// places start and stop timers, or a one-tap Allow when places aren't on.
// Renders nothing in a browser or on an app build without places.

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/app-link";
import type { PlacesState } from "@/lib/native/bridge";
import { phoneSetupState, placesLine } from "@/lib/phone-setup";
import { PHONE_SETUP_EVENT, announceSetupChange, askPlaces, readPlaces } from "./phone-actions";

export function PhonePlacesLine() {
  const [places, setPlaces] = useState<PlacesState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPlaces(await readPlaces().catch(() => null));
  }, []);

  useEffect(() => {
    // Reads the phone's places on mount; the setter runs after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PHONE_SETUP_EVENT, reload);
    return () => window.removeEventListener(PHONE_SETUP_EVENT, reload);
  }, [load]);

  if (!places || places.status === "unavailable") return null;

  const allow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await askPlaces();
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
      announceSetupChange();
    }
  };

  const state = phoneSetupState("places", {
    push: null,
    calendar: null,
    calendarsOn: false,
    reminders: null,
    contacts: null,
    contactsDone: true,
    motion: null,
    places: places.status,
  });

  return (
    <div id="phone-places" className="mt-2 border-t pt-2 text-[0.8125rem]" style={{ borderColor: "var(--border-faint)" }}>
      {state === null ? (
        <p style={{ color: "var(--text-muted)" }}>
          {placesLine(places.places.map((place) => place.name))}
          {" · "}
          <Link href="/app/places" style={{ color: "var(--text-faint)" }}>
            Manage
          </Link>
        </p>
      ) : state === "denied" ? (
        <p style={{ color: "var(--text-muted)" }}>
          Places are off. Set Location to Always in iPhone Settings → Aucosto.
        </p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0" style={{ color: "var(--text-muted)" }}>
            Let timers start and stop when you arrive and leave.
          </p>
          <button
            type="button"
            className="btn-ink h-8 shrink-0 px-2.5 text-[0.78rem]"
            disabled={busy}
            onClick={() => void allow()}
          >
            Allow
          </button>
        </div>
      )}
      {message ? (
        <p className="mt-1" role="status" style={{ color: "var(--text-muted)" }}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
