"use client";

// Settings → This iPhone, as separately collapsible rows (SettingsRow), each
// with a one-line status read from the phone. Inside the app: notifications,
// the lock-screen timer, phone calendars (which ones come in, and whether
// Aucosto's plan goes out to an "Aucosto" calendar), contacts import, drives
// and walks, places, phone app use and linked phones. In a browser: phone app
// use and the list of linked phones, so one can be signed out from anywhere.
// A partner gets notifications, the lock-screen timer and linked phones.
//
// Renders rows only; the page wraps them in the "This iPhone" group.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PlacesPanel } from "./places-panel";
import { SettingsRow } from "./settings-row";
import type {
  BridgeStatus,
  MotionStatus,
  PhoneCalendarInfo,
  PhoneCalendarSettings,
  PlacesState,
} from "@/lib/native/bridge";
import {
  contactsStatus,
  linkedPhonesStatus,
  lockScreenTimerStatus,
  motionStatus as motionStatusLine,
  phoneCalendarsStatus,
  phoneNotificationsStatus,
  placesStatus,
} from "@/lib/settings-status";

type LinkedDevice = {
  deviceId: string;
  name: string;
  linkedAt: string;
  hasPush: boolean;
};
type NativeWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

const bridgeModule = () => import("@/lib/native/bridge");

function Row({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="flex flex-col gap-2 py-1 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <p
          className="text-[0.875rem] font-medium"
          style={{ color: "var(--text)" }}
        >
          {title}
        </p>
        {detail ? (
          <p
            className="text-[0.8125rem]"
            style={{ color: "var(--text-muted)" }}
          >
            {detail}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="flex shrink-0 flex-wrap gap-2">{children}</div>
      ) : null}
    </div>
  );
}

type RowKey = "notifications" | "calendars" | "contacts" | "motion" | "linked";

const CHECKING = "Checking this phone…";

export function IphonePanel({
  isPartner = false,
  nativeHint,
  phoneAppUse,
}: {
  isPartner?: boolean;
  /** From the request's user agent, so rows render before the phone answers. */
  nativeHint?: boolean;
  /** The Phone app use row (server-loaded), placed among the phone rows. */
  phoneAppUse?: { status: string; content: React.ReactNode } | null;
}) {
  const router = useRouter();
  const [native, setNative] = useState<boolean | null>(null);
  const [devicesLoaded, setDevicesLoaded] = useState(false);
  const [places, setPlaces] = useState<PlacesState | null>(null);
  const [tooOld, setTooOld] = useState(false);
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [devices, setDevices] = useState<LinkedDevice[]>([]);
  const [calendars, setCalendars] = useState<PhoneCalendarInfo[]>([]);
  const [settings, setSettings] = useState<PhoneCalendarSettings | null>(null);
  const [contactsPlan, setContactsPlan] = useState<{
    contacts: unknown[];
    create: number;
    update: number;
  } | null>(null);
  const [motion, setMotion] = useState<MotionStatus | null>(null);
  const [message, setMessageState] = useState<{ row: RowKey; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/device/devices", {
      credentials: "same-origin",
    }).catch(() => null);
    if (response?.ok)
      setDevices(
        ((await response.json()) as { devices: LinkedDevice[] }).devices,
      );
    setDevicesLoaded(true);
    const isNative = Boolean(
      (window as NativeWindow).Capacitor?.isNativePlatform?.(),
    );
    setNative(isNative);
    if (!isNative) return;
    const { getBridge, loadCalendarSettings } = await bridgeModule();
    const bridge = getBridge();
    if (!bridge) return;
    // An older build has no motion methods: the row just stays hidden.
    setMotion(
      await bridge
        .motionStatus()
        .then((result) => result.status)
        .catch(() => null),
    );
    try {
      const next = await bridge.status();
      setStatus(next);
      setSettings(loadCalendarSettings());
      if (next.calendar === "fullAccess")
        setCalendars(
          (await bridge.listCalendars()).calendars.filter((c) => !c.isAucosto),
        );
    } catch {
      setTooOld(true);
    }
  }, []);

  useEffect(() => {
    // Reads the phone's state once on mount; the setters run after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function step(row: RowKey, work: () => Promise<string | null>) {
    setBusy(true);
    setMessageState(null);
    try {
      const text = await work();
      if (text) setMessageState({ row, text });
      await load();
    } catch (error) {
      setMessageState({
        row,
        text: error instanceof Error ? error.message : "That didn't work.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(next: PhoneCalendarSettings | null) {
    const { saveCalendarSettings } = await bridgeModule();
    saveCalendarSettings(next);
    setSettings(next);
  }

  const turnOnNotifications = () =>
    step("notifications", async () => {
      const { getBridge } = await bridgeModule();
      const result = await getBridge()?.requestNotifications();
      return result?.granted
        ? "Notifications are on."
        : "Turn them on in iPhone Settings → Aucosto → Notifications.";
    });

  const allowCalendars = () =>
    step("calendars", async () => {
      const { getBridge } = await bridgeModule();
      const result = await getBridge()?.requestCalendarAccess();
      if (!result?.granted)
        return "Allow full calendar access in iPhone Settings → Aucosto → Calendars.";
      await saveSettings({ read: true, write: true, calendarIds: [] });
      return "Calendars allowed. Syncing now…";
    }).then(() => syncNow());

  const syncNow = () =>
    step("calendars", async () => {
      const { syncPhoneCalendars } = await bridgeModule();
      const outcome = await syncPhoneCalendars(true);
      router.refresh();
      if (!outcome) return "Nothing to sync.";
      const read = outcome.read;
      const parts = [];
      if (read)
        parts.push(
          `${read.kept} phone events in Aucosto (${read.created} new, ${read.removed} gone)`,
        );
      if (settings?.write ?? true)
        parts.push(
          `${outcome.written} changes to the Aucosto calendar on this phone`,
        );
      return `Synced: ${parts.join("; ")}.`;
    });

  const stopCalendars = () =>
    step("calendars", async () => {
      await saveSettings(null);
      const response = await fetch("/api/device/calendar", {
        method: "DELETE",
        credentials: "same-origin",
      });
      const { removed } = (await response.json()) as { removed?: number };
      router.refresh();
      return `Phone calendars are off. Removed ${removed ?? 0} phone events from Aucosto. The "Aucosto" calendar on the phone stays until you delete it in Apple Calendar.`;
    });

  const toggleCalendar = (id: string) => {
    if (!settings) return;
    const all = calendars.map((c) => c.id);
    const current = settings.calendarIds.length ? settings.calendarIds : all;
    const next = current.includes(id)
      ? current.filter((value) => value !== id)
      : [...current, id];
    void saveSettings({
      ...settings,
      calendarIds: next.length === all.length ? [] : next,
    });
  };

  const checkContacts = () =>
    step("contacts", async () => {
      const { getBridge } = await bridgeModule();
      const bridge = getBridge();
      if (!bridge) return null;
      const access = await bridge.requestContactsAccess();
      if (!access.granted)
        return "Allow contacts in iPhone Settings → Aucosto → Contacts.";
      const { contacts } = await bridge.readContacts();
      const response = await fetch("/api/device/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ contacts, dryRun: true }),
      });
      if (!response.ok)
        throw new Error(`Couldn't check contacts (${response.status}).`);
      const counts = (await response.json()) as {
        create: number;
        update: number;
        unchanged: number;
      };
      setContactsPlan({
        contacts,
        create: counts.create,
        update: counts.update,
      });
      return counts.create + counts.update === 0
        ? `All ${contacts.length} contacts are already in your Rolodex.`
        : `${counts.create} new people and ${counts.update} with new details (emails, phones, birthdays). Nothing is overwritten.`;
    });

  const checkMotion = () =>
    step("motion", async () => {
      const { getBridge, syncPhoneMotion } = await bridgeModule();
      const bridge = getBridge();
      if (!bridge) return null;
      const found = await syncPhoneMotion(true);
      const { status: after } = await bridge.motionStatus();
      if (after === "denied")
        return "Turn on Motion & Fitness in iPhone Settings → Aucosto, then check again.";
      if (after === "unavailable")
        return "This phone doesn't keep motion history.";
      router.refresh();
      return found
        ? `Found ${found} new ${found === 1 ? "trip" : "trips"}. Look at Today.`
        : "Checked. Nothing new since the last look.";
    });

  const importContacts = () =>
    step("contacts", async () => {
      if (!contactsPlan) return null;
      const response = await fetch("/api/device/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          contacts: contactsPlan.contacts,
          dryRun: false,
        }),
      });
      if (!response.ok) throw new Error(`Import failed (${response.status}).`);
      const result = (await response.json()) as {
        created: number;
        updated: number;
      };
      setContactsPlan(null);
      return `Added ${result.created} people and updated ${result.updated}. Meetings with them now show on their Rolodex page when you confirm them.`;
    });

  const signOut = (device: LinkedDevice) =>
    step("linked", async () => {
      await fetch("/api/device/devices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ deviceId: device.deviceId }),
      });
      if (status?.deviceId === device.deviceId) {
        const { getBridge } = await bridgeModule();
        await getBridge()?.unlink();
      }
      return `${device.name} is signed out of widgets, the lock screen and notifications.`;
    });


  const note = (row: RowKey) =>
    message?.row === row ? (
      <p
        className="mt-2 text-[0.8125rem]"
        role="status"
        style={{ color: "var(--text-muted)" }}
      >
        {message.text}
      </p>
    ) : null;

  const isNative = native ?? nativeHint ?? false;
  const selected = new Set(
    settings?.calendarIds.length
      ? settings.calendarIds
      : calendars.map((c) => c.id),
  );
  const phoneStatus = (text: (s: BridgeStatus) => string) =>
    tooOld ? "Needs a newer app" : status ? text(status) : "Checking…";
  const thisPhoneLinked = devices.some(
    (device) => status?.deviceId === device.deviceId,
  );
  const placesVisible = Boolean(places && places.status !== "unavailable");

  return (
    <>
      {isNative && tooOld ? (
        <p
          className="px-4 py-3 text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
        >
          This version of the app is too old for these settings. Update it from
          TestFlight.
        </p>
      ) : null}
      {isNative && status && status.pendingTaps > 0 ? (
        <p
          className="px-4 py-3 text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
        >
          {status.pendingTaps} taps made offline will sync on the next
          connection.
        </p>
      ) : null}

      {isNative && !tooOld ? (
        <>
          <SettingsRow
            id="phone-notifications"
            title="Notifications"
            status={phoneStatus((s) => phoneNotificationsStatus(s.push))}
          >
            {status ? (
              <Row
                title="Nudges on this iPhone"
                detail={
                  status.push === "granted"
                    ? "On. Nudges arrive as iPhone notifications you can answer from the lock screen."
                    : status.push === "denied"
                      ? "Off in iPhone Settings → Aucosto → Notifications."
                      : "Get nudges you can answer without opening the app."
                }
              >
                {status.push === "notDetermined" ? (
                  <button
                    type="button"
                    className="btn-ink"
                    disabled={busy}
                    onClick={turnOnNotifications}
                  >
                    Turn on
                  </button>
                ) : null}
              </Row>
            ) : (
              <Checking />
            )}
            {note("notifications")}
          </SettingsRow>

          <SettingsRow
            id="lock-screen-timer"
            title="Lock-screen timer"
            status={phoneStatus((s) => lockScreenTimerStatus(s.liveActivities))}
          >
            {status ? (
              <Row
                title="Live Activities"
                detail={
                  status.liveActivities
                    ? "On. A running timer shows on the lock screen and in the Dynamic Island."
                    : "Off. Turn on Live Activities in iPhone Settings → Aucosto."
                }
              />
            ) : (
              <Checking />
            )}
          </SettingsRow>

          {isPartner ? null : (
            <>
              <SettingsRow
                id="phone-calendars"
                title="Phone calendars"
                status={phoneStatus((s) =>
                  phoneCalendarsStatus({ access: s.calendar, settings }),
                )}
              >
                {status ? (
                  <Row
                    title="Calendars on this iPhone"
                    detail={
                      status.calendar !== "fullAccess"
                        ? "Bring in every calendar on this phone (iCloud, Google, work) and keep your Aucosto plan in Apple Calendar."
                        : settings
                          ? `${settings.read ? "Phone events come into Aucosto" : "Not reading phone events"}${settings.write ? '; your plan is kept in an "Aucosto" calendar' : ""}. Syncs when you open the app.`
                          : "Allowed, but off."
                    }
                  >
                    {status.calendar !== "fullAccess" ? (
                      <button
                        type="button"
                        className="btn-ink"
                        disabled={busy}
                        onClick={allowCalendars}
                      >
                        Use phone calendars
                      </button>
                    ) : settings ? (
                      <>
                        <button
                          type="button"
                          className="btn-ink"
                          disabled={busy}
                          onClick={syncNow}
                        >
                          Sync now
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={busy}
                          onClick={stopCalendars}
                        >
                          Turn off
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-ink"
                        disabled={busy}
                        onClick={() =>
                          void saveSettings({
                            read: true,
                            write: true,
                            calendarIds: [],
                          }).then(syncNow)
                        }
                      >
                        Turn on
                      </button>
                    )}
                  </Row>
                ) : (
                  <Checking />
                )}
                {status?.calendar === "fullAccess" && settings ? (
                  <div className="flex flex-col gap-2 pt-2">
                    <label
                      className="flex min-h-[2.5rem] items-center gap-2 text-[0.8125rem]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <input
                        type="checkbox"
                        checked={settings.write}
                        onChange={(event) =>
                          void saveSettings({
                            ...settings,
                            write: event.target.checked,
                          })
                        }
                      />
                      Keep my Aucosto plan in an &ldquo;Aucosto&rdquo; calendar
                      on this phone
                    </label>
                    <p
                      className="text-[0.75rem]"
                      style={{ color: "var(--text-faint)" }}
                    >
                      Calendars to bring in. Skip any you already linked with an
                      iCal link, or they&rsquo;re matched and shown once.
                    </p>
                    {calendars.map((calendar) => (
                      <label
                        key={calendar.id}
                        className="flex min-h-[2.5rem] min-w-0 items-center gap-2 text-[0.8125rem]"
                        style={{ color: "var(--text)" }}
                      >
                        <input
                          type="checkbox"
                          checked={settings.read && selected.has(calendar.id)}
                          disabled={!settings.read}
                          onChange={() => toggleCalendar(calendar.id)}
                        />
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: calendar.colorHex }}
                        />
                        <span className="min-w-0 truncate">
                          {calendar.title}
                          <span style={{ color: "var(--text-faint)" }}>
                            {" "}
                            · {calendar.source}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : null}
                {note("calendars")}
              </SettingsRow>

              <SettingsRow
                id="phone-contacts"
                title="Contacts"
                status={phoneStatus((s) => contactsStatus(s.contacts))}
              >
                <Row
                  title="Add your phone's contacts"
                  detail="Add the people in your phone to the Rolodex (names, emails, phones, birthdays), so meetings and shared notes land on the right person. Nothing is overwritten."
                >
                  {contactsPlan &&
                  contactsPlan.create + contactsPlan.update > 0 ? (
                    <button
                      type="button"
                      className="btn-ink"
                      disabled={busy}
                      onClick={importContacts}
                    >
                      Import {contactsPlan.create + contactsPlan.update}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={busy || !status}
                      onClick={checkContacts}
                    >
                      Check contacts
                    </button>
                  )}
                </Row>
                {note("contacts")}
              </SettingsRow>

              {motion && motion !== "unavailable" ? (
                <SettingsRow
                  id="motion"
                  title="Drives and walks"
                  status={motionStatusLine(motion)}
                >
                  <Row
                    title="Motion history"
                    detail={
                      motion === "authorized"
                        ? "On. Aucosto reads when you drove or walked each time you open it, closes a timer you forgot and logs the drive. Undo is on Today."
                        : motion === "denied"
                          ? "Off. Turn on Motion & Fitness in iPhone Settings → Aucosto."
                          : "Let Aucosto read when you drove or walked, so it can close a timer you forgot and log the drive. No location is read."
                    }
                  >
                    <button
                      type="button"
                      className={
                        motion === "authorized" ? "btn-ghost" : "btn-ink"
                      }
                      disabled={busy}
                      onClick={checkMotion}
                    >
                      {motion === "authorized" ? "Check now" : "Allow"}
                    </button>
                  </Row>
                  {note("motion")}
                </SettingsRow>
              ) : null}

              {/* Mounted while hidden: PlacesPanel reads the phone itself and
                  reports back, and the row shows only on builds with places. */}
              <SettingsRow
                id="places"
                title="Places"
                status={places ? placesStatus(places) : "Checking…"}
                hidden={!placesVisible}
              >
                <PlacesPanel bare onStateChange={setPlaces} />
              </SettingsRow>
            </>
          )}
        </>
      ) : null}

      {phoneAppUse ? (
        <SettingsRow id="phone-apps" title="Phone app use" status={phoneAppUse.status}>
          {phoneAppUse.content}
        </SettingsRow>
      ) : null}

      <SettingsRow
        id="linked-phones"
        title="Linked phones"
        status={
          devicesLoaded
            ? linkedPhonesStatus({ count: devices.length, thisPhoneLinked })
            : "Checking…"
        }
      >
        <p
          className="pb-1 text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
        >
          Phones signed in to widgets, the lock screen and notifications. Sign
          one out from anywhere.
        </p>
        {devicesLoaded && devices.length === 0 ? (
          <p className="text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
            No phones yet.
          </p>
        ) : null}
        {devices.map((device) => (
          <Row
            key={device.deviceId}
            title={`${device.name}${status?.deviceId === device.deviceId ? " (this phone)" : ""}`}
            detail={`Since ${new Date(device.linkedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}${device.hasPush ? " · notifications on" : ""}`}
          >
            <button
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={() => signOut(device)}
            >
              Sign out
            </button>
          </Row>
        ))}
        {note("linked")}
      </SettingsRow>
    </>
  );
}

function Checking() {
  return (
    <p className="text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
      {CHECKING}
    </p>
  );
}
