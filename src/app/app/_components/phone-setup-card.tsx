"use client";

// "Finish setting up your phone" on Today, inside the iPhone app only. One
// row per feature that still needs a yes, each with a one-tap button that
// shows the iOS sheet right here. "Not now" hides a row on this phone; the
// card leaves once nothing is left. Which rows show is src/lib/phone-setup.ts.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { phoneSetupRows, type PhoneSetupItem, type PhoneSetupRow, type PhoneSetupStatus } from "@/lib/phone-setup";
import {
  PHONE_SETUP_EVENT,
  announceSetupChange,
  askMotion,
  askNotifications,
  askPhoneCalendars,
  askPlaces,
  askReminders,
  checkPhoneContacts,
  dismissSetup,
  importPhoneContacts,
  loadSetupDismissed,
  readPhoneSetupStatus,
} from "./phone-actions";

export function PhoneSetupCard() {
  const router = useRouter();
  const [status, setStatus] = useState<PhoneSetupStatus | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [busy, setBusy] = useState<PhoneSetupItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [contactsPlan, setContactsPlan] = useState<{ contacts: unknown[]; count: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await readPhoneSetupStatus();
      setDismissed(loadSetupDismissed());
      setStatus(next);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    // Reads the phone's state on mount (and when another ask changes it);
    // the setters run after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PHONE_SETUP_EVENT, reload);
    return () => window.removeEventListener(PHONE_SETUP_EVENT, reload);
  }, [load]);

  if (!status) return null;
  const rows = phoneSetupRows(status, dismissed);
  if (rows.length === 0 && !message) return null;

  async function run(item: PhoneSetupItem, work: () => Promise<string | null>) {
    setBusy(item);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage(text);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(null);
      announceSetupChange();
    }
  }

  const act = (row: PhoneSetupRow) => {
    switch (row.item) {
      case "notifications":
        return run(row.item, async () => (await askNotifications()).message);
      case "calendars":
        return run(row.item, async () => {
          const result = await askPhoneCalendars();
          if (result.ok) router.refresh();
          return result.message;
        });
      case "reminders":
        return run(row.item, async () => {
          const result = await askReminders();
          if (result.ok) router.refresh();
          return result.message;
        });
      case "contacts":
        return run(row.item, async () => {
          if (contactsPlan) {
            const result = await importPhoneContacts(contactsPlan.contacts);
            setContactsPlan(null);
            return result.message;
          }
          const check = await checkPhoneContacts();
          if (check.kind === "ready") setContactsPlan({ contacts: check.contacts, count: check.count });
          return check.message;
        });
      case "motion":
        return run(row.item, async () => {
          const result = await askMotion();
          if (result.ok) router.refresh();
          return result.message;
        });
      case "places":
        return run(row.item, async () => (await askPlaces()).message);
    }
  };

  const notNow = (item: PhoneSetupItem) => {
    dismissSetup(item);
    setDismissed(loadSetupDismissed());
    if (item === "contacts") setContactsPlan(null);
  };

  return (
    <section
      id="phone-setup"
      aria-label="Finish setting up your phone"
      className="fade-in rounded-lg border px-4 py-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
        Finish setting up your phone
      </p>
      {rows.length > 0 ? (
        <ul className="mt-1.5 divide-y" style={{ borderColor: "var(--border-faint)" }}>
          {rows.map((row) => (
            <li
              key={row.item}
              data-setup-item={row.item}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2"
              style={{ borderColor: "var(--border-faint)" }}
            >
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                  {row.title}
                </p>
                <p className="text-[0.78rem]" style={{ color: "var(--text-muted)" }}>
                  {row.detail}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {row.state === "ask" ? (
                  <button
                    type="button"
                    className="btn-ink h-8 px-2.5 text-[0.78rem]"
                    disabled={busy !== null}
                    onClick={() => void act(row)}
                  >
                    {row.item === "contacts" && contactsPlan ? `Import ${contactsPlan.count}` : row.action}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn-ghost h-8 px-2.5 text-[0.78rem]"
                  disabled={busy !== null}
                  onClick={() => notNow(row.item)}
                >
                  Not now
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p className="mt-1.5 text-[0.8125rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {message}
        </p>
      ) : null}
    </section>
  );
}
