"use client";

// The one "it worked / it didn't" line for a tap. `showToast` can be called
// from any client component; `AppToast` lives once in the app layout, so the
// line (and its Undo) stays put when the row that was tapped leaves the list
// or the page changes.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UndoToast, type UndoToastState } from "../finance/_components/undo-toast";

const TOAST_EVENT = "aucosto:toast";

/** Shown when a tap could not be saved, which is nearly always the connection. */
export const NOT_SAVED = "That didn't save. Check your connection and try again.";

type ToastDetail = { message: string; onUndo?: () => Promise<unknown> };

export function showToast(detail: ToastDetail) {
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail }));
}

export function AppToast() {
  const router = useRouter();
  const [toast, setToast] = useState<UndoToastState>(null);
  const close = useCallback(() => setToast(null), []);

  useEffect(() => {
    const onToast = (event: Event) => {
      const { message, onUndo } = (event as CustomEvent<ToastDetail>).detail;
      setToast({
        id: Date.now(),
        message,
        onUndo: onUndo
          ? async () => {
              try {
                await onUndo();
                router.refresh();
              } catch {
                // The toast closes after Undo, so say it on the next tick.
                window.setTimeout(() => showToast({ message: NOT_SAVED }), 0);
              }
            }
          : undefined,
      });
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, [router]);

  return <UndoToast toast={toast} onClose={close} />;
}
