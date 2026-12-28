"use client";

// One save from a tap: busy while it runs, a toast that says it worked (with
// Undo when there is one), the error or NOT_SAVED when it didn't.

import { useState } from "react";
import { NOT_SAVED, showToast } from "./app-toast";
import { useSettledRefresh } from "./use-settled-refresh";

type Failed = { ok: false; error: string };

export function useSave() {
  const refresh = useSettledRefresh();
  const [busy, setBusy] = useState(false);

  /** Resolves to the action's answer, or null when it didn't save. */
  async function save<T extends { ok: true }>(
    action: () => Promise<T | Failed>,
    message?: string,
    undo?: (result: T) => Promise<{ ok: true } | Failed>,
  ): Promise<T | null> {
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) {
        showToast({ message: (result as Failed).error });
        return null;
      }
      const saved = result as T;
      if (message) {
        showToast({
          message,
          onUndo: undo
            ? async () => {
                const back = await undo(saved);
                // The toast closes after Undo, so say why on the next tick.
                if (!back.ok) window.setTimeout(() => showToast({ message: back.error }), 0);
              }
            : undefined,
        });
      }
      refresh();
      return saved;
    } catch {
      showToast({ message: NOT_SAVED });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, save };
}
