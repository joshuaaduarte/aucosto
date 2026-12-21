"use client";

// "Dash moved to 2:15 – 3:15 PM · Undo": one line at the bottom after a
// block is dragged, for a few seconds. Lives once per timeline because the
// dragged block itself re-mounts when the page refreshes.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { dragCalendarItemAction } from "../actions";
import { BLOCK_MOVED_EVENT, type BlockMovedDetail } from "./use-block-drag";

const SHOW_MS = 7000;

export function BlockMovedToast() {
  const router = useRouter();
  const [detail, setDetail] = useState<BlockMovedDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onMoved = (event: Event) => {
      const next = (event as CustomEvent<BlockMovedDetail>).detail;
      setDetail(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDetail(null), SHOW_MS);
    };
    window.addEventListener(BLOCK_MOVED_EVENT, onMoved);
    return () => {
      window.removeEventListener(BLOCK_MOVED_EVENT, onMoved);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!detail) return null;

  const undo = () => {
    if (detail.error !== undefined) return;
    setBusy(true);
    void dragCalendarItemAction({
      id: detail.id,
      startIso: detail.before.startIso,
      endIso: detail.before.endIso,
    })
      .then(() => router.refresh())
      .finally(() => {
        setBusy(false);
        setDetail(null);
      });
  };

  return (
    <div
      role="status"
      data-testid="block-moved-toast"
      className="fixed left-1/2 z-[42] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2 text-[0.8125rem] shadow-lg"
      style={{
        bottom: "calc(var(--mobile-tabbar-height) + var(--timer-bar-height, 0px) + var(--safe-area-bottom, 0px) + 0.75rem)",
        background: "var(--text)",
        color: "var(--bg-page)",
      }}
    >
      <span className="truncate">
        {detail.error !== undefined ? detail.error : `${detail.title} moved to ${detail.label}`}
      </span>
      {detail.error === undefined ? (
        <button
          type="button"
          className="shrink-0 font-semibold underline-offset-2 hover:underline"
          onClick={undo}
          disabled={busy}
        >
          Undo
        </button>
      ) : null}
    </div>
  );
}
