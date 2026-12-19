"use client";

// Mini Josh's page: the 3D toy room with the toy Mini Josh in it.
// three.js loads here only (dynamic import). Drag sideways to turn the room
// a little. He breathes and the flies buzz unless motion is reduced; the
// loop pauses while the tab is hidden. Without WebGL it falls back to the
// drawn room.

import { useEffect, useRef, useState } from "react";
import type { MiniMeSlips, MiniMeUnlocks } from "@/lib/mini-me-look";
import { MiniJoshRoom } from "./mini-josh-room";

type Props = { stage: number; slips: MiniMeSlips; unlocks: MiniMeUnlocks; label: string };

const MAX_YAW = 0.42;

export function MiniJosh3D({ stage, slips, unlocks, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify({ stage, slips, unlocks });

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let disposed = false;
    let cleanup = () => {};
    import("./room-3d-scene")
      .then(({ buildRoom }) => {
        if (disposed) return;
        const { stage: s, slips: sl, unlocks: u } = JSON.parse(key) as Omit<Props, "label">;
        const rect = el.getBoundingClientRect();
        const room = buildRoom(cv, rect.width, rect.height, { stage: s, slips: sl, unlocks: u });
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const start = performance.now();
        let yaw = reduce ? 0 : -0.3;
        let dragging = false;
        let raf = 0;
        const draw = (now: number) => {
          room.setYaw(yaw);
          if (!reduce) room.tick((now - start) / 1000);
          room.render();
        };
        const frame = (now: number) => {
          // A short swing in at the start so it reads as 3D.
          if (!dragging) {
            const k = Math.min(1, (now - start) / 1400);
            if (k < 1) yaw = -0.3 * (1 - k) * (1 - k);
          }
          draw(now);
          raf = requestAnimationFrame(frame);
        };
        const play = () => {
          cancelAnimationFrame(raf);
          if (reduce) draw(performance.now());
          else if (document.visibilityState === "visible") raf = requestAnimationFrame(frame);
        };
        play();
        let dragX = 0;
        let dragYaw = 0;
        const down = (e: PointerEvent) => {
          dragging = true;
          dragX = e.clientX;
          dragYaw = yaw;
        };
        const move = (e: PointerEvent) => {
          if (!dragging) return;
          yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, dragYaw - (e.clientX - dragX) / 300));
          if (reduce) draw(performance.now());
        };
        const up = () => {
          dragging = false;
        };
        el.addEventListener("pointerdown", down);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        document.addEventListener("visibilitychange", play);
        const observer = new ResizeObserver(() => {
          const r = el.getBoundingClientRect();
          room.resize(r.width, r.height);
          draw(performance.now());
        });
        observer.observe(el);
        cleanup = () => {
          cancelAnimationFrame(raf);
          observer.disconnect();
          el.removeEventListener("pointerdown", down);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          document.removeEventListener("visibilitychange", play);
          room.dispose();
        };
      })
      .catch((error) => {
        console.error("[mini-me] 3D room failed", error);
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [key]);

  if (failed) {
    return <MiniJoshRoom stage={stage} slips={slips} unlocks={unlocks} className="block h-full w-full" title={label} />;
  }

  return (
    <div
      ref={wrap}
      className="relative h-full w-full touch-pan-y select-none overflow-hidden"
      style={{ cursor: "grab" }}
      role="img"
      aria-label={label}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
  );
}
