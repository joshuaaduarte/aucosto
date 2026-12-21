// The iPhone asks, shared by the "Finish setting up your phone" card on
// Today, the place suggestions there, the Phone section on Time and the
// one-line offers on Calendar and Rolodex. Client-only: every function
// reaches the native bridge (src/lib/native/bridge.ts), which is null in a
// browser. Settings → This iPhone keeps its own copies of these flows.
//
// GOTCHA: the bridge plugin answers `then`, so it must never be the value a
// promise resolves to. Every function here imports the module, calls
// getBridge() synchronously and only ever returns plain data.

import type { PhoneSetupItem, PhoneSetupStatus } from "@/lib/phone-setup";
import type { PlacesState } from "@/lib/native/bridge";
import { suggestPlaces, type PlaceSuggestion } from "@/lib/place-suggestions";

const bridgeModule = () => import("@/lib/native/bridge");

type NativeWindow = Window & { Capacitor?: { isNativePlatform?: () => boolean } };

/** Rows put off with "Not now", and the page lines dismissed on Calendar / Rolodex. */
export const PHONE_SETUP_DISMISSED_KEY = "aucosto.phoneSetup.dismissed";
/** Contacts were imported, or checked with nothing new. */
export const PHONE_CONTACTS_DONE_KEY = "aucosto.phoneSetup.contactsDone";
/** Same key as Settings → Places, so "Not now" there and here agree. */
export const PLACES_DISMISSED_KEY = "aucosto.places.dismissed";
/** Fired on window after any ask here changes something, so the others re-read. */
export const PHONE_SETUP_EVENT = "aucosto:phone-setup-changed";

export type PageLine = "page:calendar" | "page:rolodex";

export function isNativeShell(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean((window as NativeWindow).Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function writeList(key: string, values: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(values.slice(-100)));
  } catch {
    // Private mode or full storage: it just comes back next time.
  }
}

export function loadSetupDismissed(): string[] {
  return readList(PHONE_SETUP_DISMISSED_KEY);
}

export function dismissSetup(key: PhoneSetupItem | PageLine) {
  const current = loadSetupDismissed();
  if (!current.includes(key)) writeList(PHONE_SETUP_DISMISSED_KEY, [...current, key]);
}

export function contactsDone(): boolean {
  try {
    return window.localStorage.getItem(PHONE_CONTACTS_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

function markContactsDone() {
  try {
    window.localStorage.setItem(PHONE_CONTACTS_DONE_KEY, "1");
  } catch {
    // Private mode: the row comes back, and checking again says "all there".
  }
}

export function announceSetupChange() {
  window.dispatchEvent(new Event(PHONE_SETUP_EVENT));
}

/**
 * Everything the setup rows need, as plain data. Null outside the app or
 * when the app build is too old to answer status(). Each optional piece
 * (motion, places) is null on a build without it.
 */
export async function readPhoneSetupStatus(): Promise<PhoneSetupStatus | null> {
  if (!isNativeShell()) return null;
  const { getBridge, loadCalendarSettings } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return null;
  const status = await bridge.status().catch(() => null);
  if (!status) return null;
  const motion = await bridge
    .motionStatus()
    .then((result) => result.status)
    .catch(() => null);
  const places = await bridge
    .placesStatus()
    .then((result) => result.status)
    .catch(() => null);
  const settings = loadCalendarSettings();
  return {
    push: status.push ?? null,
    calendar: status.calendar ?? null,
    calendarsOn: Boolean(settings && (settings.read || settings.write)),
    reminders: status.reminders ?? null,
    contacts: status.contacts ?? null,
    contactsDone: contactsDone(),
    motion,
    places,
  };
}

/** Plain copy of the places state (never the plugin). Null outside the app or on an old build. */
export async function readPlaces(): Promise<PlacesState | null> {
  if (!isNativeShell()) return null;
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return null;
  return bridge.placesStatus().catch(() => null);
}

// ── The asks ────────────────────────────────────────────────────────────────

export type AskResult = { ok: boolean; message: string | null };

export async function askNotifications(): Promise<AskResult> {
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null };
  const result = await bridge.requestNotifications();
  return result.granted
    ? { ok: true, message: "Notifications are on." }
    : { ok: false, message: "Turn them on in iPhone Settings → Aucosto → Notifications." };
}

/**
 * Phone calendars both ways, as Settings turns them on: every calendar in,
 * the plan out to an "Aucosto" calendar. Shows the iOS sheet when needed,
 * then syncs at once. The caller refreshes the page.
 */
export async function askPhoneCalendars(): Promise<AskResult> {
  const { getBridge, saveCalendarSettings, syncPhoneCalendars } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null };
  const { status } = await bridge.calendarStatus();
  if (status !== "fullAccess") {
    const result = await bridge.requestCalendarAccess();
    if (!result.granted)
      return { ok: false, message: "Allow full calendar access in iPhone Settings → Aucosto → Calendars." };
  }
  saveCalendarSettings({ read: true, write: true, calendarIds: [] });
  const outcome = await syncPhoneCalendars(true);
  const kept = outcome?.read?.kept;
  return {
    ok: true,
    message:
      typeof kept === "number"
        ? `Phone calendars are on. ${kept} phone ${kept === 1 ? "event" : "events"} in Aucosto.`
        : "Phone calendars are on.",
  };
}

/** Siri tasks: the iOS sheet, then an "Aucosto" list in Reminders. */
export async function askReminders(): Promise<AskResult> {
  const { getBridge, syncReminders } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null };
  const result = await bridge.requestRemindersAccess();
  if (!result.granted) return { ok: false, message: "Allow Reminders in iPhone Settings → Aucosto → Reminders." };
  if (!result.list) return { ok: false, message: 'Make a list called "Aucosto" in Reminders, then open Aucosto again.' };
  await syncReminders();
  return { ok: true, message: 'Ready. Try "Hey Siri, add call the dentist to my Aucosto list".' };
}

export type ContactsCheck =
  | { kind: "denied"; message: string }
  | { kind: "nothing-new"; message: string }
  | { kind: "ready"; contacts: unknown[]; count: number; message: string };

/** Step one: the iOS sheet, then a dry run against the Rolodex. */
export async function checkPhoneContacts(): Promise<ContactsCheck> {
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { kind: "denied", message: "Open Aucosto on your iPhone to bring in contacts." };
  const access = await bridge.requestContactsAccess();
  if (!access.granted) return { kind: "denied", message: "Allow contacts in iPhone Settings → Aucosto → Contacts." };
  const { contacts } = await bridge.readContacts();
  const response = await fetch("/api/device/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ contacts, dryRun: true }),
  });
  if (!response.ok) throw new Error(`Couldn't check contacts (${response.status}).`);
  const counts = (await response.json()) as { create: number; update: number };
  const count = counts.create + counts.update;
  if (count === 0) {
    markContactsDone();
    return { kind: "nothing-new", message: `All ${contacts.length} contacts are already in your Rolodex.` };
  }
  return {
    kind: "ready",
    contacts,
    count,
    message: `${counts.create} new people and ${counts.update} with new details. Nothing is overwritten.`,
  };
}

/** Step two: the real import of what the check found. */
export async function importPhoneContacts(contacts: unknown[]): Promise<AskResult> {
  const response = await fetch("/api/device/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ contacts, dryRun: false }),
  });
  if (!response.ok) throw new Error(`Import failed (${response.status}).`);
  const result = (await response.json()) as { created: number; updated: number };
  markContactsDone();
  return { ok: true, message: `Added ${result.created} people and updated ${result.updated}.` };
}

/** Drives and walks: the first read shows iOS's Motion & Fitness sheet. */
export async function askMotion(): Promise<AskResult> {
  const { getBridge, syncPhoneMotion } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null };
  const found = await syncPhoneMotion(true);
  const { status } = await bridge.motionStatus();
  if (status === "denied")
    return { ok: false, message: "Turn on Motion & Fitness in iPhone Settings → Aucosto." };
  if (status === "unavailable") return { ok: false, message: "This phone doesn't keep motion history." };
  return {
    ok: true,
    message: found
      ? `Drives and walks are on. Found ${found} new ${found === 1 ? "trip" : "trips"}.`
      : "Drives and walks are on.",
  };
}

/** Places: asks for location, aiming for Always. */
export async function askPlaces(): Promise<AskResult & { places: PlacesState | null }> {
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null, places: null };
  const next = await bridge.requestPlacesAccess();
  if (next.status === "always")
    return { ok: true, message: "Places are on. Places you stay at show up here to save.", places: next };
  return {
    ok: false,
    message: 'Choose "Always" in iPhone Settings → Aucosto → Location, so arrivals are noticed with the app closed.',
    places: next,
  };
}

// ── Place suggestions (worked out on the phone; nothing leaves it) ──────────

export type NamedPlaceSuggestion = PlaceSuggestion & { label: string };

export async function loadPlaceSuggestions(): Promise<NamedPlaceSuggestion[]> {
  if (!isNativeShell()) return [];
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return [];
  const places = await bridge.placesStatus().catch(() => null);
  if (!places || places.status !== "always") return [];
  const result = await bridge.placeVisits().catch(() => null);
  if (!result) return [];
  const found = suggestPlaces({
    stays: result.visits.map((visit) => ({
      latitude: visit.latitude,
      longitude: visit.longitude,
      arrivedAt: new Date(visit.arrivedAt),
      departedAt: visit.departedAt ? new Date(visit.departedAt) : null,
      saved: visit.saved,
    })),
    now: new Date(),
    savedNames: places.places.map((place) => place.name),
    dismissed: readList(PLACES_DISMISSED_KEY),
    limit: Math.max(0, Math.min(5, places.max - places.places.length)),
  });
  return Promise.all(
    found.map(async (item) => {
      if (item.name) return { ...item, label: item.name };
      const looked = await bridge
        .describePlace({ latitude: item.latitude, longitude: item.longitude })
        .catch(() => ({ name: null }));
      return { ...item, label: looked.name ?? "A place you go to" };
    }),
  );
}

export async function savePlaceSuggestion(item: NamedPlaceSuggestion): Promise<AskResult> {
  const { getBridge } = await bridgeModule();
  const bridge = getBridge();
  if (!bridge) return { ok: false, message: null };
  await bridge.savePlaceAt({
    name: item.label,
    latitude: item.latitude,
    longitude: item.longitude,
    ...(item.starts ? { startsLabel: item.starts.label, startsCategory: item.starts.category } : {}),
  });
  return { ok: true, message: `Saved ${item.label}.` };
}

export function dismissPlaceSuggestion(key: string) {
  writeList(PLACES_DISMISSED_KEY, [...readList(PLACES_DISMISSED_KEY), key]);
}
