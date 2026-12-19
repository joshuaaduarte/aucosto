"use client";

// Mini Josh's page: the 3D room with the drawn Mini Josh standing in it.
// three.js loads here only (dynamic import). Drag sideways to turn the room
// a little. Without WebGL it falls back to the drawn room.

import { useEffect, useRef, useState } from "react";
import type { MiniMeSlips, MiniMeUnlocks } from "@/lib/mini-me-look";
import { MiniJoshCharacter } from "./mini-josh-character";
import { MiniJoshRoom } from "./mini-josh-room";

type Props = { stage: number; slips: MiniMeSlips; unlocks: MiniMeUnlocks; label: string };

const MAX_YAW = 0.42;

export function MiniJosh3D({ stage, slips, unlocks, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [figure, setFigure] = useState<{ x: number; y: number; height: number } | null>(null);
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
        let yaw = 0;
        const draw = () => {
          room.setYaw(yaw);
          room.render();
          setFigure(room.figure());
        };
        // A short swing in so it reads as 3D, unless motion is reduced.
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let raf = 0;
        if (!reduce) {
          const start = performance.now();
          const step = (now: number) => {
            const k = Math.min(1, (now - start) / 1400);
            yaw = -0.3 * (1 - k) * (1 - k);
            draw();
            if (k < 1) raf = requestAnimationFrame(step);
          };
          raf = requestAnimationFrame(step);
        } else {
          draw();
        }
        let dragX: number | null = null;
        let dragYaw = 0;
        const down = (e: PointerEvent) => {
          dragX = e.clientX;
          dragYaw = yaw;
          cancelAnimationFrame(raf);
        };
        const move = (e: PointerEvent) => {
          if (dragX === null) return;
          yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, dragYaw - (e.clientX - dragX) / 300));
          draw();
        };
        const up = () => {
          dragX = null;
        };
        el.addEventListener("pointerdown", down);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        const observer = new ResizeObserver(() => {
          const r = el.getBoundingClientRect();
          room.resize(r.width, r.height);
          draw();
        });
        observer.observe(el);
        cleanup = () => {
          cancelAnimationFrame(raf);
          observer.disconnect();
          el.removeEventListener("pointerdown", down);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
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

  const charH = figure ? figure.height * 1.12 : 0;
  const charW = charH * (200 / 246);
  return (
    <div
      ref={wrap}
      className="relative h-full w-full touch-pan-y select-none overflow-hidden"
      style={{ cursor: "grab" }}
      role="img"
      aria-label={label}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      {figure && Number.isFinite(figure.x) && Number.isFinite(figure.y) && figure.height > 0 ? (
        <div
          className="pointer-events-none absolute"
          aria-hidden="true"
          style={{
            left: figure.x - charW / 2,
            top: figure.y - charH * 0.95,
            width: charW,
            height: charH,
          }}
        >
          <MiniJoshCharacter stage={stage} slips={slips} />
        </div>
      ) : null}
    </div>
  );
}
