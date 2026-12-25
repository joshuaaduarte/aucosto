"use client";

// Rolodex page, inside the iPhone app only: one line offering the people
// from the phone. Two steps: check (iOS sheet + a dry run), then "Import N".
// Once imported, checked with nothing new, or put off, it shrinks to a quiet
// "Check phone contacts" link: the only place to run it again.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { phoneSetupState, type PhoneSetupRowState } from "@/lib/phone-setup";
import {
  PHONE_SETUP_EVENT,
  announceSetupChange,
  checkPhoneContacts,
  dismissSetup,
  importPhoneContacts,
  loadSetupDismissed,
  readPhoneSetupStatus,
} from "../_components/phone-actions";

export function PhoneContactsOffer() {
  const router = useRouter();
  const [state, setState] = useState<PhoneSetupRowState | null>(null);
  const [available, setAvailable] = useState(false);
  const [plan, setPlan] = useState<{ contacts: unknown[]; count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const status = await readPhoneSetupStatus().catch(() => null);
    const hidden = loadSetupDismissed().includes("page:rolodex");
    setAvailable(Boolean(status && status.contacts !== null));
    setState(status && !hidden ? phoneSetupState("contacts", status) : null);
  }, []);

  useEffect(() => {
    // Reads the phone's state on mount; the setter runs after an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const reload = () => void load();
    window.addEventListener(PHONE_SETUP_EVENT, reload);
    return () => window.removeEventListener(PHONE_SETUP_EVENT, reload);
  }, [load]);

  const go = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (plan) {
        const result = await importPhoneContacts(plan.contacts);
        setPlan(null);
        setMessage(result.message);
        router.refresh();
      } else {
        const check = await checkPhoneContacts();
        if (check.kind === "ready") setPlan({ contacts: check.contacts, count: check.count });
        setMessage(check.message);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(false);
      announceSetupChange();
    }
  };

  const notNow = () => {
    dismissSetup("page:rolodex");
    setState(null);
    setPlan(null);
    setMessage(null);
  };

  if (!state && !message && !plan) {
    if (!available) return null;
    return (
      <button
        type="button"
        className="self-start text-[0.8125rem] underline underline-offset-2"
        style={{ color: "var(--text-faint)" }}
        disabled={busy}
        onClick={() => void go()}
      >
        {busy ? "Checking your phone…" : "Check phone contacts"}
      </button>
    );
  }

  return (
    <section
      id="phone-contacts-offer"
      aria-label="Contacts from your phone"
      className="fade-in flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border px-4 py-2.5"
      style={{ borderColor: "var(--border-faint)", background: "var(--bg-page)" }}
    >
      <p className="min-w-0 flex-1 basis-56 text-[0.875rem]" style={{ color: "var(--text)" }}>
        {message ??
          (state === "denied"
            ? "Contacts are off. Allow them in iPhone Settings → Aucosto → Contacts."
            : "Bring in the people from your phone.")}
      </p>
      {state || plan ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {state === "ask" || plan ? (
            <button
              type="button"
              className="btn-ink h-8 px-2.5 text-[0.78rem]"
              disabled={busy}
              onClick={() => void go()}
            >
              {plan ? `Import ${plan.count}` : "Check contacts"}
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
