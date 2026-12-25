"use client";

// The top of Mini Josh's page: his room, and the moment of opening something
// he earned. A present stands in the room (and a bar under it says what's
// ready) until it's tapped; then the piece lands in the room with the camera
// on it, and a card says what it is and what it took. Rules:
// src/lib/mini-me-earning.ts.

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition, type ComponentProps, type CSSProperties } from "react";
import { revealOf, type ReadyReward } from "@/lib/mini-me-earning";
import { piecesOf } from "@/lib/mini-me-look";
import { openMiniRewardAction } from "../actions";
import { MiniJoshLive } from "./mini-josh-live";

type Props = Omit<ComponentProps<typeof MiniJoshLive>, "arriving" | "onPresent"> & {
  ready: ReadyReward[];
  frameStyle: CSSProperties;
};

export function MiniRoom({ ready, frameStyle, ...room }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [opened, setOpened] = useState<ReadyReward | null>(null);
  const [error, setError] = useState<string | null>(null);
  const arriving = useRef<string[]>([]);
  // The one just opened stays in `ready` until the page has caught up.
  const waiting = ready.filter((r) => r.key !== opened?.key);
  const first = waiting[0] ?? null;

  const open = useCallback(() => {
    if (!first || pending) return;
    setError(null);
    arriving.current = piecesOf(revealOf(first).thing);
    startTransition(async () => {
      const result = await openMiniRewardAction(first.key);
      if (!result.ok) {
        arriving.current = [];
        setError(result.error);
        return;
      }
      setOpened(first);
      router.refresh();
    });
  }, [first, pending, router]);

  const thing = opened ? revealOf(opened) : null;
  const inRoom = thing ? piecesOf(thing.thing).length > 0 : false;

  return (
    <div className="space-y-3">
      <div
        className="relative aspect-[1/1] w-full overflow-hidden rounded-2xl border sm:aspect-[16/10]"
        style={frameStyle}
        data-testid="mini-me-room"
      >
        <MiniJoshLive {...room} arriving={arriving} onPresent={open} />
      </div>

      {opened && thing ? (
        <div
          className="flex items-start gap-3 rounded-xl border px-4 py-3"
          style={{ background: "var(--accent-tint)", borderColor: "var(--accent-tint-strong)" }}
          role="status"
          data-testid="mini-reveal"
        >
          <span className="text-[1.875rem] leading-none" aria-hidden>
            {thing.icon}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[1.125rem] font-semibold leading-tight" style={{ color: "var(--text)" }}>
              {thing.name}
            </p>
            <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
              {thing.blurb}
              {inRoom && room.scene !== "room" ? " It's waiting in his room." : ""}
            </p>
            <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }} data-testid="mini-reveal-receipt">
              {opened.receipt}.
            </p>
          </div>
          <button type="button" className="btn-ghost shrink-0 text-[0.8125rem]" onClick={() => setOpened(null)} data-testid="mini-reveal-close">
            Close
          </button>
        </div>
      ) : null}

      {first ? (
        <button
          type="button"
          onClick={open}
          disabled={pending}
          className="flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left"
          style={{ background: "var(--bg-page)", borderColor: "var(--accent-tint-strong)" }}
          data-testid="mini-present"
        >
          <span className="text-[1.5rem] leading-none" aria-hidden>
            🎁
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
              {first.kind === "gift" ? "A good week left him something" : `${first.title} is ready`}
            </span>
            <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              {first.receipt}
              {waiting.length > 1 ? ` · ${waiting.length - 1} more after this` : ""}
            </span>
          </span>
          <span className="btn-ink shrink-0 text-[0.8125rem]">{pending ? "Opening…" : "Open"}</span>
        </button>
      ) : null}
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
