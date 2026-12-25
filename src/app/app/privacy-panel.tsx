"use client";

import { useState, useTransition } from "react";
import {
  disableDemoMode,
  enableDemoMode,
  resetDemoMode,
  savePrivacySettings,
  type PrivacyState,
} from "./privacy-actions";

const initialState: PrivacyState = undefined;

export function PrivacyPanel({
  financeVisible,
  isDemoMode,
}: {
  financeVisible: boolean;
  isDemoMode: boolean;
}) {
  const [showMoney, setShowMoney] = useState(financeVisible);
  const [settingsState, setSettingsState] = useState<PrivacyState>(initialState);
  const [settingsPending, startSettings] = useTransition();
  const [demoPending, startDemoTransition] = useTransition();
  const [demoMessage, setDemoMessage] = useState<PrivacyState>(initialState);

  const toggleMoney = (next: boolean) => {
    setShowMoney(next);
    startSettings(async () => {
      const form = new FormData();
      if (next) form.set("financeVisible", "on");
      try {
        setSettingsState(await savePrivacySettings(undefined, form));
      } catch {
        setShowMoney(!next);
        setSettingsState({ ok: false, error: "Couldn't save that. Try again." });
      }
    });
  };

  const muted = { color: "var(--text-muted)" } as const;
  const okStyle = { color: "var(--text)" } as const;
  const errorStyle = { color: "var(--accent-strong)" } as const;

  // Plain styling to match the rest of Settings; it sits inside a
  // collapsed "Privacy" row.
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <label className="flex min-h-[2.5rem] items-start gap-3">
          <input
            type="checkbox"
            name="financeVisible"
            checked={showMoney}
            disabled={settingsPending}
            onChange={(event) => toggleMoney(event.target.checked)}
            className="mt-1"
          />
          <span className="min-w-0">
            <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
              Show Money
            </span>
            <span className="block text-[0.8125rem]" style={muted}>
              With this off, Money is removed from the navigation, Today and its own pages until
              you turn it back on.
            </span>
          </span>
        </label>
        {settingsState ? (
          <p className="text-[0.8125rem]" role="status" style={settingsState.ok ? okStyle : errorStyle}>
            {settingsState.ok ? settingsState.message : settingsState.error}
          </p>
        ) : null}
      </div>

      <div className="space-y-3 border-t pt-4" style={{ borderColor: "var(--border-faint)" }}>
        <div>
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Sample data{isDemoMode ? " (on)" : ""}
          </p>
          <p className="text-[0.8125rem]" style={muted}>
            Swap in made-up data so you can show the app without showing your real numbers.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {isDemoMode ? (
            <>
              <button
                type="button"
                disabled={demoPending}
                onClick={() =>
                  startDemoTransition(async () => {
                    setDemoMessage(await disableDemoMode());
                  })
                }
                className="btn-ghost w-full sm:w-auto"
              >
                Back to my real data
              </button>
              <button
                type="button"
                disabled={demoPending}
                onClick={() =>
                  startDemoTransition(async () => {
                    setDemoMessage(await resetDemoMode());
                  })
                }
                className="btn-ink w-full sm:w-auto"
              >
                Reset the sample data
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={demoPending}
              onClick={() =>
                startDemoTransition(async () => {
                  setDemoMessage(await enableDemoMode());
                })
              }
              className="btn-ink w-full sm:w-auto"
            >
              Show sample data
            </button>
          )}
        </div>
        <p className="text-[0.8125rem]" style={muted} role="status">
          {demoMessage?.ok === true ? (
            <span style={okStyle}>{demoMessage.message}</span>
          ) : demoMessage?.ok === false ? (
            <span style={errorStyle}>{demoMessage.error}</span>
          ) : (
            "Sample data is kept apart from your real data."
          )}
        </p>
      </div>
    </div>
  );
}
