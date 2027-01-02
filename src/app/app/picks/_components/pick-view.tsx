"use client";

// The player. It covers itself the moment the video ends, so YouTube's own
// "watch next" tiles never get a turn, and the way on is to stop.

import Link from "@/components/app-link";
import { useEffect, useRef, useState } from "react";
import type { PickKind } from "@/lib/better-picks";
import { useSave } from "../../_components/use-save";
import { setPickStateAction } from "../actions";

const PLAYER_ORIGIN = "https://www.youtube-nocookie.com";

export function PickView({
  id,
  title,
  url,
  kind,
  videoId,
  finished,
}: {
  id: string;
  title: string;
  url: string;
  kind: PickKind;
  videoId: string | null;
  finished: boolean;
}) {
  const { busy, save } = useSave();
  const [done, setDone] = useState(finished);
  /** The video reached its end while this page was open. */
  const [ended, setEnded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  // YouTube's player reports its state to a page that says it's listening.
  useEffect(() => {
    if (!videoId) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== PLAYER_ORIGIN || event.source !== frame.current?.contentWindow || typeof event.data !== "string") return;
      try {
        const data = JSON.parse(event.data) as { event?: string; info?: unknown };
        const state =
          data.event === "onStateChange"
            ? data.info
            : data.event === "infoDelivery"
              ? (data.info as { playerState?: unknown } | null)?.playerState
              : null;
        if (state === 0) setEnded(true);
      } catch {
        // Not one of the player's messages.
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [videoId]);

  const finish = () =>
    void save(
      () => setPickStateAction(id, "finished"),
      "Finished",
      async () => {
        const back = await setPickStateAction(id, "open");
        if (back.ok) setDone(false);
        return back;
      },
    ).then((saved) => {
      if (saved) setDone(true);
    });

  return (
    <div className="space-y-4">
      {videoId && !ended ? (
        <div className="overflow-hidden rounded-xl border" style={{ borderColor: "var(--border-soft)", background: "#000", aspectRatio: "16 / 9" }}>
          <iframe
            ref={frame}
            className="size-full"
            src={`${PLAYER_ORIGIN}/embed/${videoId}?playsinline=1&rel=0&enablejsapi=1`}
            title={title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id }), PLAYER_ORIGIN)}
            data-testid="pick-player"
          />
        </div>
      ) : null}
      {ended ? (
        <div className="rounded-xl border px-5 py-8 text-center" style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }} data-testid="pick-ended">
          <p className="text-[1.125rem] font-semibold" style={{ color: "var(--text)" }}>
            That&apos;s the end
          </p>
          <p className="mt-1 text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Good place to stop. You can lock your phone now.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {!videoId ? (
          <a href={url} target="_blank" rel="noreferrer" className="btn-ink" data-testid="pick-open">
            {kind === "watch" ? "Open the video" : "Open the article"}
          </a>
        ) : null}
        {done ? (
          <Link href="/app" className="btn-ghost">
            Go to Today
          </Link>
        ) : (
          <button type="button" className={videoId ? "btn-ink" : "btn-ghost"} onClick={finish} disabled={busy} data-testid="pick-finish">
            Finished
          </button>
        )}
        {videoId ? (
          <a href={url} target="_blank" rel="noreferrer" className="ml-auto text-[0.75rem] underline underline-offset-2" style={{ color: "var(--text-faint)" }}>
            Won&apos;t play? Open on YouTube
          </a>
        ) : null}
      </div>
    </div>
  );
}
