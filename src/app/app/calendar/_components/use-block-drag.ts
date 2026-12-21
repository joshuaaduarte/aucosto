"use client";

// Pick up a planned block and move it, or stretch its bottom edge.
// Mouse: press and move a few pixels. Touch: hold still for a moment (so a
// normal swipe still scrolls the page), then drag; the page stops scrolling
// while the block is held. The math lives in src/lib/block-drag.ts.

import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DRAG_START_PX,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  draggedWindow,
  sameWindow,
  type DragMode,
  type DragWindow,
} from "@/lib/block-drag";

type Press = {
  pointerId: number;
  startY: number;
  mode: DragMode;
  touch: boolean;
  active: boolean;
  timer: ReturnType<typeof setTimeout> | null;
};

export type DragPreview = { mode: DragMode; window: DragWindow };

export function useBlockDrag({
  enabled,
  original,
  minutesPerPx,
  onDrop,
}: {
  enabled: boolean;
  original: DragWindow | null;
  /** Lane minutes per rendered pixel. */
  minutesPerPx: number;
  /** Save the new spot; resolve false to put the block back. */
  onDrop: (next: DragWindow, before: DragWindow) => Promise<boolean>;
}) {
  const elementRef = useRef<HTMLButtonElement | null>(null);
  const pressRef = useRef<Press | null>(null);
  const suppressClickRef = useRef(false);
  const [preview, setPreview] = useState<DragPreview | null>(null);

  // While a block is held on a touch screen, stop the page from scrolling.
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !enabled) return;
    const block = (event: TouchEvent) => {
      if (pressRef.current?.active) event.preventDefault();
    };
    element.addEventListener("touchmove", block, { passive: false });
    return () => element.removeEventListener("touchmove", block);
  }, [enabled]);

  const end = useCallback(() => {
    const press = pressRef.current;
    if (press?.timer) clearTimeout(press.timer);
    pressRef.current = null;
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!enabled || !original || event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const touch = event.pointerType !== "mouse";
    const edge = touch ? 14 : 8;
    const mode: DragMode = event.clientY >= rect.bottom - edge && rect.height >= 24 ? "resize" : "move";
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const press: Press = { pointerId, startY: event.clientY, mode, touch, active: false, timer: null };
    if (touch) {
      press.timer = setTimeout(() => {
        press.active = true;
        try {
          target.setPointerCapture(pointerId);
        } catch {
          // The pointer may already be gone.
        }
        navigator.vibrate?.(10);
        setPreview({ mode, window: original });
      }, LONG_PRESS_MS);
    }
    pressRef.current = press;
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (!press || !original || event.pointerId !== press.pointerId) return;
    const dy = event.clientY - press.startY;
    if (!press.active) {
      if (press.touch) {
        // Moved before the hold finished: it's a scroll, not a pick-up.
        if (Math.abs(dy) > LONG_PRESS_SLOP_PX) end();
        return;
      }
      if (Math.abs(dy) < DRAG_START_PX) return;
      press.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setPreview({ mode: press.mode, window: draggedWindow(original, press.mode, dy * minutesPerPx) });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (!press || event.pointerId !== press.pointerId) return;
    const wasActive = press.active;
    end();
    if (!wasActive || !original) return;
    suppressClickRef.current = true;
    const dy = event.clientY - press.startY;
    const next = draggedWindow(original, press.mode, dy * minutesPerPx);
    if (sameWindow(next, original)) {
      setPreview(null);
      return;
    }
    // Keep showing the new spot until the page comes back with it.
    setPreview({ mode: press.mode, window: next });
    void onDrop(next, original)
      .then((saved) => {
        if (!saved) setPreview(null);
      })
      .catch(() => setPreview(null));
  };

  const onPointerCancel = () => {
    end();
    setPreview(null);
  };

  /** True once, right after a drag, so the click that ends it opens nothing. */
  const consumeClick = () => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    return true;
  };

  return {
    elementRef,
    preview,
    clearPreview: () => setPreview(null),
    consumeClick,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  };
}

/** One "Moved … · Undo" line for the whole timeline (blocks re-mount on refresh). */
export const BLOCK_MOVED_EVENT = "aucosto:block-moved";
export type BlockMovedDetail =
  | {
      id: string;
      title: string;
      before: { startIso: string; endIso: string };
      label: string;
      error?: undefined;
    }
  | { error: string };
