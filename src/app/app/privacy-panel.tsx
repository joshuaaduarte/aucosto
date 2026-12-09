"use client";

import { useActionState, useState, useTransition } from "react";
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
  const [settingsState, settingsAction, settingsPending] = useActionState(
    savePrivacySettings,
    initialState,
  );
  const [demoPending, startDemoTransition] = useTransition();
  const [demoMessage, setDemoMessage] = useState<PrivacyState>(initialState);

  const muted = { color: "var(--text-muted)" } as const;
  const okStyle = { color: "var(--text)" } as const;
  const errorStyle = { color: "var(--accent-strong)" } as const;

  // Plain styling to match the rest of Settings; it sits inside a
  // collapsed "Privacy and demo workspace" row.
  return (
    <div className="space-y-6">
      <form action={settingsAction} className="space-y-3">
        <label className="flex min-h-[2.5rem] items-start gap-3">
          <input
            type="checkbox"
            name="financeVisible"
            defaultChecked={financeVisible}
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
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[0.8125rem]" style={muted} role="status">
            {settingsState?.ok === true ? (
              <span style={okStyle}>{settingsState.message}</span>
            ) : settingsState?.ok === false ? (
              <span style={errorStyle}>{settingsState.error}</span>
            ) : (
              "Changes apply when you save."
            )}
          </p>
          <button type="submit" disabled={settingsPending} className="btn-ink w-full sm:w-auto">
            {settingsPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>

      <div className="space-y-3 border-t pt-4" style={{ borderColor: "var(--border-faint)" }}>
        <div>
          <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            Demo workspace{isDemoMode ? " (on)" : ""}
          </p>
          <p className="text-[0.8125rem]" style={muted}>
            Switch to sample data so you can show the app without showing your real numbers.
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
              Turn on the demo workspace
            </button>
          )}
        </div>
        <p className="text-[0.8125rem]" style={muted} role="status">
          {demoMessage?.ok === true ? (
            <span style={okStyle}>{demoMessage.message}</span>
          ) : demoMessage?.ok === false ? (
            <span style={errorStyle}>{demoMessage.error}</span>
          ) : (
            "The demo workspace is kept apart from your real time and money data."
          )}
        </p>
      </div>
    </div>
  );
}
