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
  requestContactsAccess(): Promise<{ granted: boolean; status: BridgeStatus["contacts"] }>;
  readContacts(): Promise<{ contacts: unknown[] }>;
  todayCache(): Promise<{ today: unknown }>;
  pending(): Promise<{ taps: Array<{ label: string; at: string }> }>;
  queueTimer(options: { action: string }): Promise<{ ok: boolean; queued?: boolean; message?: string }>;
}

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
