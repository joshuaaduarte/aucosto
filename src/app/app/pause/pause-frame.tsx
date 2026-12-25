// The one frame for the pause and lock screens: the whole phone screen, with
// no menus around it, so the only things to tap are the ones that matter. The
// words sit at the top; the buttons sit at the bottom, under the thumb.

import type { ReactNode } from "react";

export function PauseFrame({ children }: { children: ReactNode }) {
  return (
    <div
      // Above the tab bar, timer bar and "+" (40 to 42) and modal backdrops (50).
      className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain"
      style={{ background: "var(--bg-app)" }}
      data-testid="pause-frame"
    >
      <div
        className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 text-center"
        style={{
          paddingTop: "calc(var(--safe-area-top) + 1.75rem)",
          paddingBottom: "calc(var(--safe-area-bottom) + 0.75rem)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

const RADIUS = 47;
const LENGTH = 2 * Math.PI * RADIUS;

/** Mini Josh's face inside a ring. The ring is the wait on the pause, and the
 *  tasks closed on the lock. */
export function FaceRing({
  progress,
  tone = "wait",
  small = false,
  label,
  children,
}: {
  /** 0 to 1. */
  progress: number;
  tone?: "wait" | "done";
  small?: boolean;
  label: string;
  children: ReactNode;
}) {
  const at = Math.max(0, Math.min(1, progress));
  return (
    <div className={`relative mx-auto shrink-0 ${small ? "size-[6.5rem]" : "size-[8.5rem]"}`}>
      <div className="absolute inset-[7%] overflow-hidden rounded-full">{children}</div>
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" role="img" aria-label={label}>
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--border-soft)" strokeWidth="3.5" />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke={tone === "done" ? "var(--positive)" : "var(--accent)"}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - at)}
          opacity={at === 0 ? 0 : 1}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
        />
      </svg>
    </div>
  );
}
