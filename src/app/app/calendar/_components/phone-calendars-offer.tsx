"use client";

// Calendar page, inside the iPhone app only: while phone calendars aren't
// on, one line offering them with a button that shows the iOS sheet, turns
// them on (every calendar in, the plan out) and syncs. Dismissible on this
// phone. Settings → This iPhone keeps the finer controls.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { phoneSetupState, type PhoneSetupRowState } from "@/lib/phone-setup";
import {
  PHONE_SETUP_EVENT,
  announceSetupChange,
  askPhoneCalendars,
  dismissSetup,
  loadSetupDismissed,
  readPhoneSetupStatus,
} from "../../_components/phone-actions";

export function PhoneCalendarsOffer() {
  const router = useRouter();
  const [state, setState] = useState<PhoneSetupRowState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const status = await readPhoneSetupStatus().catch(() => null);
    const hidden = loadSetupDismissed().includes("page:calendar");
    setState(status && !hidden ? phoneSetupState("calendars", status) : null);
  }, []);

  useEffect(() => {
    // Reads the phone's state on mount; the setter runs after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PHONE_SETUP_EVENT, reload);
    return () => window.removeEventListener(PHONE_SETUP_EVENT, reload);
  }, [load]);

  if (!state && !message) return null;

  const allow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await askPhoneCalendars();
      setMessage(result.message);
      if (result.ok) router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
      announceSetupChange();
    }
  };

  const notNow = () => {
    dismissSetup("page:calendar");
    setState(null);
    setMessage(null);
  };

  return (
    <section
      id="phone-calendars-offer"
      aria-label="Phone calendars"
      className="fade-in flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border px-4 py-2.5"
      style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
    >
      <p className="min-w-0 flex-1 basis-56 text-[0.875rem]" style={{ color: "var(--text)" }}>
        {message ??
          (state === "denied"
            ? "Phone calendars are off. Allow full access in iPhone Settings → Aucosto → Calendars."
            : "Show your phone's calendars here (iCloud, Google, work).")}
      </p>
      {state ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {state === "ask" ? (
            <button
              type="button"
              className="btn-ink h-8 px-2.5 text-[0.78rem]"
              disabled={busy}
              onClick={() => void allow()}
            >
              Use phone calendars
            </button>
          ) : null}
          <button type="button" className="btn-ghost h-8 px-2.5 text-[0.78rem]" disabled={busy} onClick={notNow}>
            Not now
          </button>
        </div>
      ) : null}
    </section>
  );
}
