"use client";

// Mini Josh's page: his room in 3D with him in it. Shows his picture at
// once, then swaps in the live room when the models load (three.js loads
// here only). In the room he walks between his stations; a caption says
// what he's doing. The camera starts close and follows him so his face
// reads on a phone; a corner button backs off to the whole room. Drag
// sideways to turn the room a little. Without WebGL the picture stays.

import { useEffect, useRef, useState } from "react";
import type { LiveRoomHandle } from "./room-live-scene";
import { moodModel, roomLight, type MoodKey } from "@/lib/mini-me-look";
import type { Activity, AnaActivity, FitKey, SceneKey } from "@/lib/mini-me-routine";

type Props = {
  mood: MoodKey;
  stage: number;
  building: boolean;
  pieces: string[];
  picture: string;
  label: string;
  cycle: Activity[];
  scene: SceneKey;
  outfit: FitKey;
  /** Ana in the room (reading or asleep); null away from it. */
  ana: AnaActivity | null;
};

const MAX_YAW = 0.45;
const FRAME_MS = 1000 / 30;

export function MiniJoshLive({ mood, stage, building, pieces, picture, label, cycle, scene, outfit, ana }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [doing, setDoing] = useState<number>(0);
  const [close, setClose] = useState(true);
  const handle = useRef<LiveRoomHandle | null>(null);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
    handle.current?.setClose(close);
  }, [close]);
  const key = JSON.stringify({ mood, stage, building, pieces, cycle, scene, outfit, ana });

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let disposed = false;
    let cleanup = () => {};
    const opts = JSON.parse(key) as Pick<Props, "mood" | "stage" | "building" | "pieces" | "cycle" | "scene" | "outfit" | "ana">;
    const asleep = opts.cycle[0]?.key === "sleeping";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    import("./room-live-scene")
      .then(async ({ buildLiveRoom }) => {
        const rect = el.getBoundingClientRect();
        const hour = new Date().getHours();
        const room = await buildLiveRoom(cv, rect.width, rect.height, {
          sceneUrl: `/mini-me/${opts.scene}.glb`,
          scene: opts.scene,
          outfit: opts.outfit,
          joshUrl: asleep ? "/mini-me/josh-sleep.glb" : moodModel(opts.mood),
          pieces: opts.pieces,
          light: roomLight(opts.stage, hour, opts.building),
          motion: !reduce,
          cycle: opts.cycle,
          ana: opts.ana,
          anaUrl: opts.ana === "sleeping" ? "/mini-me/ana-sleep.glb" : opts.ana ? "/mini-me/ana.glb" : null,
          onActivity: (i) => {
            if (!disposed) setDoing(i);
          },
        });
        if (disposed) {
          room.dispose();
          return;
        }
        handle.current = room;
        room.setClose(closeRef.current, true);
        let yaw = 0;
        let raf = 0;
        let last = 0;
        let visible = true;
        const start = performance.now();
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          if (!visible || now - last < FRAME_MS) return;
          last = now;
          // A short swing in so it reads as 3D.
          const k = Math.min(1, (now - start) / 1400);
          if (k < 1 && !reduce) room.setYaw(yaw - 0.3 * (1 - k) * (1 - k));
          else if (k >= 1 && k < 1.1) room.setYaw(yaw);
          room.frame(now);
        };
        if (reduce) room.frame(0);
        else raf = requestAnimationFrame(loop);
        setReady(true);

        let dragX: number | null = null;
        let dragYaw = 0;
        const down = (e: PointerEvent) => {
          dragX = e.clientX;
          dragYaw = yaw;
        };
        const move = (e: PointerEvent) => {
          if (dragX === null) return;
          yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, dragYaw - (e.clientX - dragX) / 300));
          room.setYaw(yaw);
          if (reduce) room.frame(0);
        };
        const up = () => {
          dragX = null;
        };
        el.addEventListener("pointerdown", down);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        const resize = new ResizeObserver(() => {
          const r = el.getBoundingClientRect();
          room.resize(r.width, r.height);
          room.frame(performance.now());
        });
        resize.observe(el);
        // Stop drawing when he's scrolled away or the tab is hidden.
        const seen = new IntersectionObserver(([entry]) => {
          visible = Boolean(entry?.isIntersecting) && !document.hidden;
        });
        seen.observe(el);
        const onHide = () => {
          visible = !document.hidden;
        };
        document.addEventListener("visibilitychange", onHide);
        cleanup = () => {
          cancelAnimationFrame(raf);
          resize.disconnect();
          seen.disconnect();
          document.removeEventListener("visibilitychange", onHide);
          el.removeEventListener("pointerdown", down);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          handle.current = null;
          room.dispose();
        };
      })
      .catch((error) => {
        console.error("[mini-me] live room failed", error);
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [key]);

  return (
    <div
      ref={wrap}
      className="relative h-full w-full touch-pan-y select-none overflow-hidden"
      style={{ cursor: ready ? "grab" : "default" }}
      role="img"
      aria-label={label}
      data-testid="mini-me-live"
      data-ready={ready ? "true" : "false"}
    >
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full transition-opacity duration-500"
        style={{ opacity: ready ? 1 : 0 }}
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local picture, shown until the 3D room loads */}
      <img
        src={picture}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[4%] mx-auto h-[88%] w-auto object-contain transition-opacity duration-500"
        style={{ opacity: ready && !failed ? 0 : 1 }}
      />
      {ready && !failed ? (
        <button
          type="button"
          className="absolute right-2.5 top-2.5 rounded-full px-3 py-1 text-[0.75rem] font-semibold shadow-sm"
          style={{ background: "rgba(255,255,255,0.88)", color: "#3b3428" }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            setClose((c) => !c);
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
              handle.current?.setClose(!close, true);
              handle.current?.frame(0);
            }
          }}
          aria-pressed={!close}
          data-testid="mini-me-zoom"
        >
          {close ? "Whole room" : "Close up"}
        </button>
      ) : null}
      {ready && !failed && cycle.length > 0 ? (
        <p
          className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-full px-3 py-1 text-[0.75rem] font-semibold shadow-sm"
          style={{ background: "rgba(255,255,255,0.88)", color: "#3b3428" }}
          aria-live="polite"
          data-testid="mini-me-doing"
        >
          {doing < 0 ? "On his way…" : (cycle[doing]?.label ?? cycle[0]?.label)}
        </p>
      ) : null}
    </div>
  );
}
