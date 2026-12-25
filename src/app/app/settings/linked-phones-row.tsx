"use client";

// Settings → Linked phones: phones signed in to widgets, the lock screen and
// notifications, so one can be signed out from anywhere. No phones, no row.

import { useCallback, useEffect, useState } from "react";
import { linkedPhonesStatus } from "@/lib/settings-status";
import { SettingsRow } from "./settings-row";

type LinkedDevice = { deviceId: string; name: string; linkedAt: string; hasPush: boolean };

const bridgeModule = () => import("@/lib/native/bridge");

export function LinkedPhonesRow() {
  const [devices, setDevices] = useState<LinkedDevice[]>([]);
  const [thisDeviceId, setThisDeviceId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/device/devices", { credentials: "same-origin" }).catch(() => null);
    if (response?.ok) setDevices(((await response.json()) as { devices: LinkedDevice[] }).devices);
    const { getBridge } = await bridgeModule();
    const status = await getBridge()
      ?.status()
      .catch(() => null);
    setThisDeviceId(status?.deviceId ?? null);
  }, []);

  useEffect(() => {
    // Reads the list once on mount; the setters run after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function signOut(device: LinkedDevice) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/device/devices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ deviceId: device.deviceId }),
      });
      if (!response.ok) throw new Error("Couldn't sign that phone out. Try again.");
      if (thisDeviceId === device.deviceId) {
        const { getBridge } = await bridgeModule();
        await getBridge()?.unlink();
      }
      setMessage(`${device.name} is signed out of widgets, the lock screen and notifications.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  if (devices.length === 0 && !message) return null;

  return (
    <SettingsRow
      id="linked-phones"
      title="Linked phones"
      status={linkedPhonesStatus({
        count: devices.length,
        thisPhoneLinked: devices.some((device) => device.deviceId === thisDeviceId),
      })}
    >
      <p className="pb-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        Signed in to widgets, the lock screen and notifications.
      </p>
      <ul>
        {devices.map((device) => (
          <li key={device.deviceId} className="flex items-center justify-between gap-3 py-1.5">
            <div className="min-w-0">
              <p className="truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                {device.name}
                {device.deviceId === thisDeviceId ? " (this phone)" : ""}
              </p>
              <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                Since {new Date(device.linkedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                {device.hasPush ? " · notifications on" : ""}
              </p>
            </div>
            <button type="button" className="btn-ghost shrink-0" disabled={busy} onClick={() => void signOut(device)}>
              Sign out
            </button>
          </li>
        ))}
      </ul>
      {message ? (
        <p className="mt-2 text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {message}
        </p>
      ) : null}
    </SettingsRow>
  );
}
