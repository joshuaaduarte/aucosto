"use client";

// The web side of the iPhone app's own plugin, AucostoBridge
// (ios/App/App/Native/AucostoBridgePlugin.swift). Only ever does anything
// inside the app; in a browser `getBridge()` returns null.

import { Capacitor, registerPlugin } from "@capacitor/core";

export type BridgeStatus = {
  linked: boolean;
  deviceId: string | null;
  push: "granted" | "denied" | "notDetermined";
  liveActivities: boolean;
  calendar: "fullAccess" | "writeOnly" | "denied" | "notDetermined";
  contacts: "authorized" | "limited" | "denied" | "notDetermined";
  /** Missing on builds before the Reminders list. */
  reminders?: "fullAccess" | "denied" | "notDetermined";
  pendingTaps: number;
  appGroup: boolean;
};

export type PhoneCalendarInfo = {
  id: string;
  title: string;
  colorHex: string;
  source: string;
  isAucosto: boolean;
  isSubscribed: boolean;
};

type Plan = { from: string; to: string; blocks: Array<{ id: string; title: string; start: string; end: string; notes: string | null }> };

export interface AucostoBridgePlugin {
  status(): Promise<BridgeStatus>;
  link(options: { token: string; deviceId: string; role: string; name?: string | null }): Promise<{ linked: boolean }>;
  unlink(): Promise<void>;
  requestNotifications(): Promise<{ granted: boolean }>;
  refresh(): Promise<{ ok: boolean; error?: string }>;
  calendarStatus(): Promise<{ status: BridgeStatus["calendar"] }>;
  requestCalendarAccess(): Promise<{ granted: boolean; status: BridgeStatus["calendar"] }>;
  listCalendars(): Promise<{ calendars: PhoneCalendarInfo[] }>;
  readEvents(options: { from: string; to: string; calendarIds?: string[] }): Promise<{ events: unknown[] }>;
  writePlan(options: Plan): Promise<{ written: number; skipped?: string }>;
  requestRemindersAccess(): Promise<{ granted: boolean; list: boolean; status: NonNullable<BridgeStatus["reminders"]> }>;
  readReminders(): Promise<{ reminders: unknown[] }>;
  completeReminders(options: { ids: string[] }): Promise<{ completed: number }>;
  requestContactsAccess(): Promise<{ granted: boolean; status: BridgeStatus["contacts"] }>;
  readContacts(): Promise<{ contacts: unknown[] }>;
  motionStatus(): Promise<{ status: MotionStatus }>;
  readMotion(options: { from: string; to: string }): Promise<{ segments: unknown[]; status: MotionStatus; error?: string }>;
  placesStatus(): Promise<PlacesState>;
  requestPlacesAccess(): Promise<PlacesState>;
  savePlaceHere(options: { name: string; startsLabel?: string; startsCategory?: string }): Promise<PlacesState>;
  updatePlace(options: { id: string; startsLabel?: string; startsCategory?: string }): Promise<PlacesState>;
  removePlace(options: { id: string }): Promise<PlacesState>;
  syncPlaces(): Promise<{ ok: boolean }>;
  placeVisits(): Promise<{ visits: PhoneVisit[] }>;
  /** "Your day": does this phone send its stops? `sharing` is null until asked. */
  stopsStatus(): Promise<{ sharing: boolean | null; location: PlacesState["status"] }>;
  setStopsSharing(options: { on: boolean }): Promise<{ sharing: boolean | null; location: PlacesState["status"] }>;
  savePlaceAt(options: {
    name: string;
    latitude: number;
    longitude: number;
    startsLabel?: string;
    startsCategory?: string;
    /** Circle size in metres; builds before the map use their own. */
    radius?: number;
  }): Promise<PlacesState>;
  describePlace(options: { latitude: number; longitude: number }): Promise<{ name: string | null }>;
  todayCache(): Promise<{ today: unknown }>;
  pending(): Promise<{ taps: Array<{ label: string; at: string }> }>;
  queueTimer(options: { action: string }): Promise<{ ok: boolean; queued?: boolean; message?: string }>;
}

export type MotionStatus = "authorized" | "denied" | "notDetermined" | "unavailable";

/** A place saved on the phone (also kept in Aucosto for the Places map). */
export type SavedPlace = { id: string; name: string; startsLabel?: string; startsCategory?: string };
/** A stay iOS noticed. Read in the web view only (stops go up natively, when that's on). */
export type PhoneVisit = { latitude: number; longitude: number; arrivedAt: string; departedAt?: string; saved: boolean };
export type PlacesState = {
  status: "always" | "whenInUse" | "denied" | "notDetermined" | "unavailable";
  places: SavedPlace[];
  max: number;
};

let plugin: AucostoBridgePlugin | null = null;

export function isNativeApp(): boolean {
  try {
    // Calls reject when an older build lacks the plugin; callers catch that.
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getBridge(): AucostoBridgePlugin | null {
  if (!isNativeApp()) return null;
  plugin ??= registerPlugin<AucostoBridgePlugin>("AucostoBridge");
  return plugin;
}

// ── Settings kept on the phone (the web view's storage) ─────────────────────

const CALENDAR_SETTINGS_KEY = "aucosto.phoneCalendar.settings";
const CALENDAR_LAST_SYNC_KEY = "aucosto.phoneCalendar.lastAt";
const CALENDAR_MIN_INTERVAL_MS = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export type PhoneCalendarSettings = {
  /** Phone events → Aucosto. */
  read: boolean;
  /** Aucosto's blocks → the "Aucosto" calendar on the phone. */
  write: boolean;
  /** Empty = every calendar except Aucosto's own. */
  calendarIds: string[];
};

export function loadCalendarSettings(): PhoneCalendarSettings | null {
  try {
    const raw = window.localStorage.getItem(CALENDAR_SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as PhoneCalendarSettings) : null;
  } catch {
    return null;
  }
}

export function saveCalendarSettings(settings: PhoneCalendarSettings | null) {
  try {
    if (settings) window.localStorage.setItem(CALENDAR_SETTINGS_KEY, JSON.stringify(settings));
    else window.localStorage.removeItem(CALENDAR_SETTINGS_KEY);
    window.localStorage.removeItem(CALENDAR_LAST_SYNC_KEY);
  } catch {
    // Private mode or full storage: the setting just won't stick.
  }
}

export type CalendarSyncOutcome = {
  read: { created: number; updated: number; removed: number; kept: number } | null;
  written: number;
};

/** Phone calendars both ways. `force` skips the 15-minute spacing. */
export async function syncPhoneCalendars(force = false): Promise<CalendarSyncOutcome | null> {
  const bridge = getBridge();
  const settings = loadCalendarSettings();
  if (!bridge || !settings || (!settings.read && !settings.write)) return null;
  const last = Number(window.localStorage.getItem(CALENDAR_LAST_SYNC_KEY) ?? 0);
  if (!force && Date.now() - last < CALENDAR_MIN_INTERVAL_MS) return null;
  const { status } = await bridge.calendarStatus();
  if (status !== "fullAccess") return null;
  window.localStorage.setItem(CALENDAR_LAST_SYNC_KEY, String(Date.now()));

  const now = Date.now();
  const from = new Date(now - 14 * DAY).toISOString();
  const to = new Date(now + 60 * DAY).toISOString();
  const events = settings.read
    ? (await bridge.readEvents({ from, to, calendarIds: settings.calendarIds })).events
    : [];
  const response = await fetch("/api/device/calendar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ from, to, events, read: settings.read }),
  });
  if (!response.ok) throw new Error(`Calendar sync failed (${response.status})`);
  const result = (await response.json()) as { synced: CalendarSyncOutcome["read"]; plan: Plan };
  let written = 0;
  if (settings.write) {
    written = (await bridge.writePlan(result.plan)).written;
  }
  return { read: result.synced, written };
}

// ── The "Aucosto" Reminders list ────────────────────────────────────────────

/**
 * What's in the phone's "Aucosto" Reminders list becomes tasks; reminders
 * Aucosto is done with are ticked off. Resolves to how many tasks changed, or
 * null when it's off or the app build can't do it.
 */
export async function syncReminders(): Promise<number | null> {
  const bridge = getBridge();
  if (!bridge || (await bridge.status()).reminders !== "fullAccess") return null;
  const { reminders } = await bridge.readReminders();
  if (reminders.length === 0) return 0;
  const response = await fetch("/api/device/reminders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ reminders }),
  });
  if (!response.ok) throw new Error(`Reminders sync failed (${response.status})`);
  const result = (await response.json()) as { created: number; finished: number; complete: string[] };
  if (result.complete.length > 0) await bridge.completeReminders({ ids: result.complete });
  return result.created + result.finished;
}

// ── Drives and walks (Core Motion history) ──────────────────────────────────

const MOTION_LAST_SYNC_KEY = "aucosto.motion.lastAt";
const MOTION_MIN_INTERVAL_MS = 20 * 60 * 1000;
const MOTION_LOOKBACK_MS = 2 * DAY;

/**
 * Reads the last two days of motion on the phone and sends it to
 * /api/motion/app, which drafts drives and walks into "Did these happen?".
 * The first run shows iOS's Motion & Fitness sheet. At most every 20 minutes
 * unless `force`. Resolves to the number of new trips, or null when skipped.
 */
export async function syncPhoneMotion(force = false): Promise<number | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  const last = Number(window.localStorage.getItem(MOTION_LAST_SYNC_KEY) ?? 0);
  if (!force && Date.now() - last < MOTION_MIN_INTERVAL_MS) return null;
  const { status } = await bridge.motionStatus();
  if (status === "denied" || status === "unavailable") return null;
  window.localStorage.setItem(MOTION_LAST_SYNC_KEY, String(Date.now()));

  // With saved places the phone also runs its own catch-up (queued arrivals
  // and departures plus motion, /api/device/motion). That call reports "ok"
  // even when its motion read came back empty, so the motion history is still
  // read and sent from here afterwards: the server skips trips it already
  // has. An app build without places rejects here and falls through.
  let nativeOk = false;
  if (status === "authorized") {
    const places = await bridge.placesStatus().catch(() => null);
    if (places && places.places.length > 0) {
      nativeOk = (await bridge.syncPlaces().catch(() => ({ ok: false }))).ok;
    }
  }

  const now = Date.now();
  const { segments } = await bridge.readMotion({
    from: new Date(now - MOTION_LOOKBACK_MS).toISOString(),
    to: new Date(now).toISOString(),
  });
  if (segments.length === 0) return nativeOk ? 1 : 0;
  const response = await fetch("/api/motion/app", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ segments: segments.slice(-5000) }),
  });
  if (!response.ok) throw new Error(`Motion sync failed (${response.status})`);
  const result = (await response.json()) as { newTrips?: number };
  return Math.max(result.newTrips ?? 0, nativeOk ? 1 : 0);
}
