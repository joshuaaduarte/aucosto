"use client";

// Mini Josh's page: a room of his apartment in 3D, with him in it when he's
// there (which room is on screen is up to mini-room.tsx). Shows his picture at
// once, then swaps in the live room when the models load (three.js loads
// here only). In the room he walks between his stations; a caption says
// what he's doing. You can touch it: pinch (or the + and - buttons, or
// ctrl + scroll) zooms anywhere between the whole room and close on him,
// dragging turns the room, a double tap finds him again, and chips jump to
// set views. Tapping him, Ana or Arlo gets a reaction; tapping a thing he
// uses sends him over to it; tapping the window peeks at the other half of
// the day. A photo button saves the picture. Without WebGL the picture stays.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { LiveRoomHandle, ViewKey } from "./room-live-scene";
import { moodModel, roomLight, type MoodKey } from "@/lib/mini-me-look";
import { HOME_ROOMS, STATION_SCENE, isHomeRoom, type Activity, type AnaActivity, type FitKey, type HomeRoom, type SceneKey } from "@/lib/mini-me-routine";
import type { BuildKey, BuildPlace } from "@/lib/mini-me-earning";
import { ROOM_NAME } from "@/lib/mini-me-rooms";
import type { Layout } from "@/lib/mini-me-scenes";
import { saveMiniLayoutAction } from "../actions";

type Props = {
  mood: MoodKey;
  stage: number;
  building: boolean;
  pieces: string[];
  picture: string;
  label: string;
  cycle: Activity[];
  /** The place on screen. */
  scene: SceneKey;
  /** He's in it (false = you're looking round a room he isn't in). */
  here: boolean;
  /** The whole home on screen, names over the rooms; `scene` is the room that's live in it. */
  whole?: boolean;
  /** The room he's in, when he's home (its name is lit). */
  hisRoom?: HomeRoom | null;
  /** The room a present waits in. */
  present?: HomeRoom | null;
  /** A tap on another room. */
  onRoom?: (room: HomeRoom) => void;
  /** Which step of the cycle he's on, and where he walked in from, if he just did. */
  index: number;
  from: SceneKey | null;
  /** Something you called him over for. */
  call: Activity | null;
  /** He's doing it without you: 1 = keeps looking round for you, 2 = an app is open. */
  alone: 0 | 1 | 2;
  /** He walked out toward step `index`. */
  onLeave: (index: number) => void;
  /** A tap on something in a room he isn't in: he comes over for it. */
  onCall: (activity: Activity) => void;
  outfit: FitKey;
  /** Ana in the bedroom (reading or asleep). */
  ana: AnaActivity | null;
  /** Where the movable pieces stand (saved; pieces not named are at home). */
  layout: Layout;
  /** The piece he's half way through building, standing where he builds it. */
  wip?: { build: BuildKey; place: BuildPlace; pct: number } | null;
  /** Pieces just opened: read when the room is next built, and shown arriving. */
  arriving?: RefObject<string[]>;
  /** A tap on the present in his room. */
  onPresent?: () => void;
};

/** How far a drag can turn the room, and how far it settles back to. */
const DRAG_YAW = 1.0;
const REST_YAW = 0.72;
const FRAME_MS = 1000 / 30;
const ZOOM_TOP = 1.35;
/** Which camera chip is lit: following him, the whole place, a set view, or none after a free zoom. */
type Aim = "him" | "all" | ViewKey | null;
const VIEW_LABEL: Record<ViewKey, string> = {
  desk: "Desk",
  bed: "Bed",
  workshop: "Workshop",
  sofa: "Sofa",
  stairs: "Stairs",
  stove: "Stove",
  table: "Table",
  closet: "Closet",
  mirror: "Mirror",
  top: "From above",
};

const pill = "rounded-full px-3 py-1 text-[0.75rem] font-semibold shadow-sm";
const pillStyle = (on: boolean) => ({ background: on ? "#3b3428" : "rgba(255,255,255,0.88)", color: on ? "#ffffff" : "#3b3428" });

export function MiniJoshLive({ mood, stage, building, pieces, picture, label, cycle, scene, here, whole = false, hisRoom = null, present = null, onRoom, index, from, call, alone, onLeave, onCall, outfit, ana, layout, wip = null, arriving, onPresent }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  /** The live room has shown at least once: between rooms it fades instead of going back to the picture. */
  const [seen, setSeen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [doing, setDoing] = useState<string | null>(cycle[index]?.label ?? null);
  const [pick, setPick] = useState<Aim>("him");
  const [views, setViews] = useState<ViewKey[]>([]);
  const [peek, setPeek] = useState(false);
  const [sky, setSky] = useState<[string, string] | null>(null);
  const [say, setSay] = useState<string | null>(null);
  const [canDecorate, setCanDecorate] = useState(false);
  const [decorating, setDecorating] = useState(false);
  /** The arrangement as it stands now (moves made here are ahead of the saved prop). */
  const arranged = useRef<Layout>(layout);
  const decorOn = useRef(false);
  const handle = useRef<LiveRoomHandle | null>(null);
  /** The camera as the person left it, so a rebuilt room comes back the same. */
  const cam = useRef<{ pick: Aim; zoom: number }>({ pick: "him", zoom: 1 });
  const redraw = useRef<() => void>(() => {});
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = JSON.stringify({ mood, stage, building, pieces, cycle, scene, here, whole, present, index, from, call, alone, outfit, ana, peek, wip });
  const told = useRef({ onPresent, onLeave, onCall, onRoom });
  const names = useRef<Partial<Record<HomeRoom, HTMLButtonElement | null>>>({});
  useEffect(() => {
    told.current = { onPresent, onLeave, onCall, onRoom };
  }, [onPresent, onLeave, onCall, onRoom]);

  const speak = useCallback((text: string) => {
    if (!text) return;
    setSay(text);
    if (sayTimer.current) clearTimeout(sayTimer.current);
    sayTimer.current = setTimeout(() => setSay(null), 2600);
  }, []);
  // With reduced motion there is one still frame, drawn before the names exist: place them once they do.
  useEffect(() => {
    if (whole && ready) redraw.current();
  }, [whole, ready]);
  useEffect(() => () => void (sayTimer.current && clearTimeout(sayTimer.current)), []);

  /** Point the camera: at him, the whole place, a set view, or a free zoom. */
  const aim = useCallback((next: Aim, zoom?: number) => {
    const room = handle.current;
    if (!room) return;
    if (next === "him") room.setZoom(1);
    else if (next === "all") room.setZoom(0);
    else if (next) room.setView(next);
    else room.setZoom(zoom ?? room.getZoom());
    if (!whole) cam.current = { pick: next, zoom: room.getZoom() };
    setPick(next);
    redraw.current();
  }, [whole]);

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let disposed = false;
    let cleanup = () => {};
    const opts = JSON.parse(key) as RoomProps & { peek: boolean };
    const asleep = opts.cycle[opts.index]?.key === "sleeping";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    import("./room-live-scene")
      .then(async ({ buildLiveRoom, warmRoom }) => {
        const rect = el.getBoundingClientRect();
        const hour = (new Date().getHours() + (opts.peek ? 12 : 0)) % 24;
        // Only pieces this room really has now; the list is used once.
        const news = (arriving?.current ?? []).filter((name) => opts.pieces.includes(name));
        const light = roomLight(opts.stage, hour, opts.building);
        const room = await buildLiveRoom(cv, rect.width, rect.height, {
          sceneUrl: `/mini-me/${opts.scene}.glb`,
          scene: opts.scene,
          outfit: opts.outfit,
          joshUrl: asleep ? "/mini-me/josh-sleep.glb" : moodModel(opts.mood),
          pieces: opts.pieces,
          light,
          motion: !reduce,
          cycle: opts.cycle,
          startIndex: opts.index,
          here: opts.here,
          whole: opts.whole,
          homePieces: opts.pieces,
          present: opts.present,
          arriveFrom: opts.from,
          call: opts.call,
          alone: opts.alone,
          onLeave: (next) => {
            if (!disposed) told.current.onLeave(next);
          },
          ana: opts.ana,
          layout: arranged.current,
          wip: opts.wip,
          reveal: news,
          anaUrl: opts.ana === "sleeping" ? "/mini-me/ana-sleep.glb" : opts.ana ? "/mini-me/ana.glb" : null,
          onActivity: (text) => {
            if (!disposed) setDoing(text);
          },
        });
        if (disposed) {
          room.dispose();
          return;
        }
        handle.current = room;
        // The next room he'll walk into.
        const ahead = opts.cycle[(opts.index + 1) % opts.cycle.length];
        if (!reduce && ahead) warmRoom(STATION_SCENE[ahead.station]);
        if (news.length > 0 && arriving) arriving.current = [];
        setSky(light.backdrop);
        setViews(room.views);
        setCanDecorate(room.canDecorate);
        if (room.canDecorate && decorOn.current) room.setDecorate(true);
        else if (decorOn.current) {
          decorOn.current = false;
          setDecorating(false);
        }
        // Back to where the camera was (a set view only if this place has it); a room without him is shown whole.
        const was = opts.whole ? { pick: "all" as Aim, zoom: 0 } : !opts.here && cam.current.pick === "him" ? { pick: "all" as Aim, zoom: 0 } : cam.current;
        const lit = was.pick === "him" || was.pick === "all" || was.pick === null || room.views.includes(was.pick) ? was.pick : null;
        setPick(lit);
        if (was.pick && was.pick !== "him" && was.pick !== "all" && room.views.includes(was.pick)) room.setView(was.pick, true);
        else room.setZoom(was.pick === "all" ? 0 : was.pick === "him" ? 1 : was.zoom, true);
        let yaw = 0;
        let raf = 0;
        let last = 0;
        let visible = true;
        const start = performance.now();
        // The rooms' names ride along as the home turns.
        const label = () => {
          if (!opts.whole) return;
          for (const { room: name, x, y } of room.names()) {
            const tag = names.current[name];
            if (tag) Object.assign(tag.style, { left: `${x * 100}%`, top: `${y * 100}%`, visibility: "visible" });
          }
        };
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          if (!visible || now - last < FRAME_MS) return;
          last = now;
          // A short swing in so it reads as 3D.
          const k = Math.min(1, (now - start) / 1400);
          // Let go past the resting angle and the room settles back.
          if (touches.size === 0 && Math.abs(yaw) > REST_YAW) yaw += (Math.sign(yaw) * REST_YAW - yaw) * 0.18;
          room.setYaw(k < 1 && !reduce ? yaw - 0.3 * (1 - k) * (1 - k) : yaw);
          room.frame(now);
          label();
        };
        const still = () => {
          room.frame(0);
          label();
        };
        redraw.current = () => {
          if (reduce) still();
        };
        if (reduce) still();
        else raf = requestAnimationFrame(loop);
        setReady(true);
        setSeen(true);

        // Fingers on the room: one drags it round, two pinch to zoom, a quick touch is a tap.
        const touches = new Map<number, { x: number; y: number }>();
        let dragX: number | null = null;
        let dragYaw = 0;
        let pinch: { gap: number; zoom: number } | null = null;
        let downAt = 0;
        let moved = 0;
        let lastTap = 0;
        const gap = () => {
          const [a, b] = [...touches.values()];
          return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
        };
        const freeZoom = (zoom: number) => {
          room.setZoom(zoom, reduce);
          if (!opts.whole) cam.current = { pick: null, zoom: room.getZoom() };
          setPick(null);
          redraw.current();
        };
        const down = (e: PointerEvent) => {
          // Buttons over the room are not touches on the room.
          if (e.target instanceof Element && e.target.closest("button")) return;
          touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touches.size === 2) {
            pinch = { gap: gap(), zoom: room.getZoom() };
            dragX = null;
          } else if (touches.size === 1) {
            dragX = e.clientX;
            dragYaw = yaw;
            downAt = performance.now();
            moved = 0;
          }
        };
        const move = (e: PointerEvent) => {
          const t = touches.get(e.pointerId);
          if (!t) return;
          moved += Math.abs(e.clientX - t.x) + Math.abs(e.clientY - t.y);
          t.x = e.clientX;
          t.y = e.clientY;
          if (pinch && touches.size === 2) {
            const g = gap();
            if (pinch.gap > 0 && g > 0) freeZoom(pinch.zoom + Math.log2(g / pinch.gap) * 0.9);
            return;
          }
          if (dragX === null) return;
          yaw = Math.max(-DRAG_YAW, Math.min(DRAG_YAW, dragYaw - (e.clientX - dragX) / 300));
          if (reduce) {
            yaw = Math.max(-REST_YAW, Math.min(REST_YAW, yaw));
            room.setYaw(yaw);
            still();
          }
        };
        const up = (e: PointerEvent) => {
          const had = touches.delete(e.pointerId);
          if (touches.size < 2) pinch = null;
          if (touches.size > 0) return;
          const wasDrag = dragX !== null;
          dragX = null;
          const now = performance.now();
          if (!had || !wasDrag || e.type === "pointercancel" || moved > 8 || now - downAt > 400) return;
          const r = el.getBoundingClientRect();
          if (decorOn.current) {
            // Rearranging: a tap picks a piece, then a ring moves it there.
            const res = room.decorTap(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
            speak(res.message);
            if (res.layout) {
              arranged.current = res.layout;
              void saveMiniLayoutAction(res.layout).then((saved) => {
                if (!saved.ok) speak(saved.error);
              });
            }
            redraw.current();
            return;
          }
          if (opts.here && !opts.whole && now - lastTap < 320) {
            // A double tap finds him again.
            room.setZoom(1, reduce);
            cam.current = { pick: "him", zoom: 1 };
            setPick("him");
            redraw.current();
            lastTap = 0;
            return;
          }
          lastTap = now;
          const hit = room.tap(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), now);
          if (hit?.room) return void told.current.onRoom?.(hit.room);
          if (hit?.call) told.current.onCall(hit.call);
          if (hit?.present) told.current.onPresent?.();
          else if (hit?.peek) setPeek((p) => !p);
          else if (hit) speak(hit.message);
        };
        const wheel = (e: WheelEvent) => {
          if (!e.ctrlKey && !e.metaKey) return; // plain scrolling still scrolls the page
          e.preventDefault();
          freeZoom(room.getZoom() - e.deltaY * 0.01);
        };
        el.addEventListener("pointerdown", down);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
        el.addEventListener("wheel", wheel, { passive: false });
        const resize = new ResizeObserver(() => {
          const r = el.getBoundingClientRect();
          room.resize(r.width, r.height);
          room.frame(reduce ? 0 : performance.now());
          label();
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
          window.removeEventListener("pointercancel", up);
          el.removeEventListener("wheel", wheel);
          handle.current = null;
          redraw.current = () => {};
          room.dispose();
        };
      })
      .catch((error) => {
        console.error("[mini-me] live room failed", error);
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      setReady(false);
      cleanup();
    };
  }, [key, speak, arriving]);

  const photo = async () => {
    const room = handle.current;
    if (!room) return;
    const url = room.snapshot();
    try {
      const file = new File([await (await fetch(url)).blob()], "mini-josh.jpg", { type: "image/jpeg" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch {
      // Sharing was closed or isn't here: fall through to a plain download.
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = "mini-josh.jpg";
    a.click();
    speak("Photo saved.");
  };

  const decorate = () => {
    const room = handle.current;
    if (!room) return;
    const on = !decorOn.current;
    decorOn.current = on;
    setDecorating(on);
    room.setDecorate(on);
    if (on) {
      aim("all");
      speak("Tap something to move it.");
    }
    redraw.current();
  };

  const live = ready && !failed;
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  const wide = isHomeRoom(scene) || scene === "office" ? "Whole room" : "Zoom out";
  const chips: Array<[Aim, string]> = [...(here ? ([["him", "Him"]] as Array<[Aim, string]>) : []), ["all", wide], ...views.map((v): [Aim, string] => [v, VIEW_LABEL[v]])];

  return (
    <div
      ref={wrap}
      className="relative h-full w-full touch-pan-y select-none overflow-hidden"
      style={{ cursor: ready ? "grab" : "default" }}
      role="img"
      aria-label={label}
      data-testid="mini-me-live"
      data-ready={ready ? "true" : "false"}
      data-peek={peek ? "true" : "false"}
    >
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{ opacity: (ready || seen) && !failed ? 1 : 0, background: sky ? `linear-gradient(${sky[0]}, ${sky[1]})` : undefined }}
        aria-hidden="true"
      />
      <canvas
        ref={canvas}
        className={`absolute inset-0 h-full w-full transition-opacity ${ready ? "duration-500" : "duration-0"}`}
        style={{ opacity: ready ? 1 : 0 }}
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local picture, shown until the 3D room loads */}
      <img
        src={picture}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[4%] mx-auto h-[88%] w-auto object-contain transition-opacity duration-500"
        style={{ opacity: (ready || seen) && !failed ? 0 : 1 }}
      />
      {whole && live
        ? HOME_ROOMS.map((room) => (
            <button
              key={room}
              ref={(el) => {
                names.current[room] = el;
              }}
              type="button"
              className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold shadow-sm"
              style={{ visibility: "hidden", ...pillStyle(hisRoom === room) }}
              onPointerDown={stop}
              onClick={() => onRoom?.(room)}
              aria-label={`${ROOM_NAME[room]}${hisRoom === room ? ", he's here" : ""}${present === room ? ", a present is waiting" : ""}`}
              data-testid={`mini-home-${room}`}
            >
              {present === room ? "🎁 " : ""}
              {ROOM_NAME[room]}
            </button>
          ))
        : null}
      {seen && !failed && !whole ? (
        <div
          className="absolute inset-x-2.5 top-2.5 flex gap-1.5 overflow-x-auto [scrollbar-width:none]"
          onPointerDown={stop}
          data-testid="mini-me-views"
        >
          {chips.map(([value, text]) => (
            <button
              key={value}
              type="button"
              className={`${pill} shrink-0`}
              style={pillStyle(pick === value)}
              aria-pressed={pick === value}
              data-testid={value === "all" ? "mini-me-zoom" : `mini-me-view-${value}`}
              onClick={() => aim(value)}
            >
              {text}
            </button>
          ))}
          {canDecorate ? (
            <button
              type="button"
              className={`${pill} shrink-0`}
              style={pillStyle(decorating)}
              aria-pressed={decorating}
              data-testid="mini-me-decorate"
              onClick={decorate}
            >
              {decorating ? "Done" : "Rearrange"}
            </button>
          ) : null}
        </div>
      ) : null}
      {live ? (
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5" onPointerDown={stop}>
          <button
            type="button"
            className={pill}
            style={pillStyle(false)}
            aria-label="Zoom out"
            data-testid="mini-me-zoom-out"
            onClick={() => aim(null, Math.max(0, (handle.current?.getZoom() ?? 1) - 0.34))}
          >
            −
          </button>
          <button
            type="button"
            className={pill}
            style={pillStyle(false)}
            aria-label="Zoom in"
            data-testid="mini-me-zoom-in"
            onClick={() => aim(null, Math.min(ZOOM_TOP, (handle.current?.getZoom() ?? 1) + 0.34))}
          >
            +
          </button>
          <button type="button" className={pill} style={pillStyle(false)} data-testid="mini-me-photo" onClick={photo}>
            Photo
          </button>
        </div>
      ) : null}
      {live && say ? (
        <p
          className={`${pill} pointer-events-none absolute left-1/2 top-12 max-w-[86%] -translate-x-1/2 text-center`}
          style={pillStyle(true)}
          role="status"
          data-testid="mini-me-say"
        >
          {say}
        </p>
      ) : null}
      {live && here && !whole && cycle.length > 0 ? (
        <p
          className={`${pill} pointer-events-none absolute bottom-2.5 left-2.5 max-w-[52%]`}
          style={pillStyle(false)}
          aria-live="polite"
          data-testid="mini-me-doing"
        >
          {doing ?? "On his way…"}
        </p>
      ) : null}
    </div>
  );
}

type RoomProps = Pick<Props, "mood" | "stage" | "building" | "pieces" | "cycle" | "scene" | "here" | "whole" | "present" | "index" | "from" | "call" | "alone" | "outfit" | "ana" | "wip">;
