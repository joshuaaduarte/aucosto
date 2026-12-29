"use client";

// Mini Josh's page: his apartment in 3D, with him in it when he's home (which
// room is on screen is up to mini-room.tsx). Shows his picture at once, then
// swaps in the live room when the models load (three.js loads here only).
//
// Getting around (Josh, 2026-12-29: "the UX of navigating it is weird") works
// like one place, not six pictures: going to another room, the camera glides
// there from where it is, with the room you're leaving on screen until the next
// is ready. Zooming out of a room steps back to the whole home; zooming in on
// the whole home, or tapping a room, goes in; the stairs go up and down. Dragging
// turns the view and leaves it there (with a mouse, up and down too). Pinch, the
// + and - buttons or ctrl + scroll zoom, a double tap finds him. Tapping him, Ana
// or Arlo gets a reaction; tapping a thing he uses sends him over to it; tapping
// the window peeks at the other half of the day. Without WebGL the picture stays.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { LiveRoomHandle } from "./room-live-scene";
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
  /** Zoomed out past a room: the whole home. */
  onHome?: () => void;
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

/** How far a drag can turn the room: until you'd look along its walls. */
const TURN = 0.8;
/** How much higher or lower a mouse drag can look from. */
const LEAN = { down: -0.33, up: 0.8 };
const FRAME_MS = 1000 / 30;
const ZOOM_TOP = 1.35;
const ZOOM_STEP = 0.34;
/** Zooming this far past a room goes out to the whole home; this far into the home goes into a room. */
const PAST_ROOM = -0.12;
const INTO_ROOM = 0.3;
/** What the camera is on: him, the whole room, straight down, or wherever a free zoom left it. */
type Aim = "him" | "all" | "above" | null;

/** Started as this file loads, so the 3D code comes down alongside the page instead of after it. */
const roomCode = typeof window === "undefined" ? null : import("./room-live-scene");
roomCode?.catch(() => {});

const pill = "rounded-full px-3 py-1 text-[0.75rem] font-semibold shadow-sm";
const zoomPill = "flex h-8 w-8 items-center justify-center rounded-full text-[1rem] font-semibold shadow-sm disabled:opacity-40 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10";
const pillStyle = (on: boolean) => ({ background: on ? "#3b3428" : "rgba(255,255,255,0.88)", color: on ? "#ffffff" : "#3b3428" });

export function MiniJoshLive({ mood, stage, building, pieces, picture, label, cycle, scene, here, whole = false, hisRoom = null, present = null, onRoom, onHome, index, from, call, alone, onLeave, onCall, outfit, ana, layout, wip = null, arriving, onPresent }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  /** The live room has shown at least once: between rooms it fades instead of going back to the picture. */
  const [seen, setSeen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [doing, setDoing] = useState<string | null>(cycle[index]?.label ?? null);
  const [pick, setPick] = useState<Aim>("him");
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
  const turn = useRef({ yaw: 0, lean: 0 });
  /** Which room (or the whole home) the camera was last in. */
  const lastPlace = useRef<string | null>(null);
  /** The room on screen now, kept there until the next one is ready to take its place. */
  const onScreen = useRef<{ room: LiveRoomHandle; stop: () => void } | null>(null);
  const redraw = useRef<() => void>(() => {});
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = JSON.stringify({ mood, stage, building, pieces, cycle, scene, here, whole, present, index, from, call, alone, outfit, ana, peek, wip });
  const told = useRef({ onPresent, onLeave, onCall, onRoom, onHome });
  const names = useRef<Partial<Record<HomeRoom, HTMLButtonElement | null>>>({});
  useEffect(() => {
    told.current = { onPresent, onLeave, onCall, onRoom, onHome };
  }, [onPresent, onLeave, onCall, onRoom, onHome]);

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

  /** Point the camera: at him, the whole room, or straight down. */
  const aim = useCallback((next: "him" | "all" | "above") => {
    const room = handle.current;
    if (!room) return;
    if (next === "above") room.setAbove(true);
    else room.setZoom(next === "him" ? 1 : 0);
    cam.current = { pick: next, zoom: room.getZoom() };
    setPick(next);
    redraw.current();
  }, []);
  /** Zoom to a point between; past the ends it goes out to the whole home, or into the room at x, y. */
  const zoomTo = useCallback(
    (zoom: number, at?: { x: number; y: number }) => {
      const room = handle.current;
      if (!room) return;
      if (whole && zoom > INTO_ROOM) {
        const under = at ? room.tap(at.x, at.y, 0)?.room : null;
        return told.current.onRoom?.(under ?? hisRoom ?? "living");
      }
      if (!whole && zoom < PAST_ROOM && isHomeRoom(scene)) return told.current.onHome?.();
      room.setZoom(zoom);
      if (!whole) cam.current = { pick: null, zoom: room.getZoom() };
      setPick(null);
      redraw.current();
    },
    [whole, hisRoom, scene],
  );
  const zoomer = useRef(zoomTo);
  useEffect(() => {
    zoomer.current = zoomTo;
  }, [zoomTo]);

  // Leaving the page.
  useEffect(() => {
    const cv = canvas.current;
    return () => {
      onScreen.current?.stop();
      onScreen.current?.room.dispose(true);
      onScreen.current = null;
      handle.current = null;
      if (cv) void roomCode?.then(({ leaveHome }) => leaveHome(cv)).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let disposed = false;
    const opts = JSON.parse(key) as RoomProps & { peek: boolean };
    const asleep = opts.cycle[opts.index]?.key === "sleeping";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Off toward the next room right away; it takes over on the way.
    const before = onScreen.current?.room ?? null;
    if (isHomeRoom(opts.scene)) before?.headFor(opts.whole ? "home" : opts.scene);
    (roomCode ?? import("./room-live-scene"))
      .then(async ({ buildLiveRoom, warmRoom }) => {
        const rect = el.getBoundingClientRect();
        const hour = (new Date().getHours() + (opts.peek ? 12 : 0)) % 24;
        // Only pieces this room really has now; the list is used once.
        const news = (arriving?.current ?? []).filter((name) => opts.pieces.includes(name));
        const light = roomLight(opts.stage, hour, opts.building);
        const room = await buildLiveRoom(cv, rect.width, rect.height, {
          scene: opts.scene,
          outfit: opts.outfit,
          josh: asleep ? "josh-sleep" : moodModel(opts.mood),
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
          // Asked for once the room is ready to go up: the one before is still moving.
          cameFrom: () => onScreen.current?.room.pose() ?? null,
          anaModel: opts.ana === "sleeping" ? "ana-sleep" : opts.ana ? "ana" : null,
          onActivity: (text) => {
            if (!disposed) setDoing(text);
          },
        });
        if (disposed) {
          room.dispose(true);
          return;
        }
        // The one before steps aside.
        const first = !onScreen.current;
        onScreen.current?.stop();
        onScreen.current?.room.dispose(true);
        handle.current = room;
        // The next room he'll walk into.
        const ahead = opts.cycle[(opts.index + 1) % opts.cycle.length];
        if (!reduce && ahead) warmRoom(STATION_SCENE[ahead.station]);
        if (news.length > 0 && arriving) arriving.current = [];
        setSky(light.backdrop);
        setCanDecorate(room.canDecorate);
        if (room.canDecorate && decorOn.current) room.setDecorate(true);
        else if (decorOn.current) {
          decorOn.current = false;
          setDecorating(false);
        }
        // The camera as it was left; a room without him is shown whole.
        const was = opts.whole ? { pick: "all" as Aim, zoom: 0 } : !opts.here && cam.current.pick === "him" ? { pick: "all" as Aim, zoom: 0 } : cam.current;
        setPick(was.pick);
        // From another room it glides; on the first look, and with reduced motion, it's just there.
        const snap = first || reduce;
        if (was.pick === "above") room.setAbove(true, snap);
        else room.setZoom(was.pick === "all" ? 0 : was.pick === "him" ? 1 : was.zoom, snap);
        const at = turn.current;
        // A new place is seen from the usual side, turned to on the way there.
        const place = opts.whole ? "home" : opts.scene;
        let righting = lastPlace.current !== null && lastPlace.current !== place;
        lastPlace.current = place;
        if (righting && reduce) Object.assign(at, { yaw: 0, lean: 0 });
        room.setTurn(at.yaw, at.lean);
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
          // A short swing in on the first look, so it reads as 3D.
          const k = first ? Math.min(1, (now - start) / 1400) : 1;
          if (righting) {
            if (touches.size > 0) righting = false;
            at.yaw *= 0.9;
            at.lean *= 0.9;
          }
          room.setTurn(at.yaw - 0.3 * (1 - k) * (1 - k), at.lean);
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
        let dragY = 0;
        let from = { yaw: 0, lean: 0 };
        let pinch: { gap: number; zoom: number } | null = null;
        let downAt = 0;
        let moved = 0;
        let lastTap = 0;
        const gap = () => {
          const [a, b] = [...touches.values()];
          return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
        };
        /** A point on the page as the room sees it: -1..1, up positive. */
        const spot = (x: number, y: number) => {
          const r = el.getBoundingClientRect();
          return { x: ((x - r.left) / r.width) * 2 - 1, y: -(((y - r.top) / r.height) * 2 - 1) };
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
            dragY = e.clientY;
            from = { ...at };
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
            const [a, b] = [...touches.values()];
            if (pinch.gap > 0 && g > 0 && a && b) zoomer.current(pinch.zoom + Math.log2(g / pinch.gap) * 0.9, spot((a.x + b.x) / 2, (a.y + b.y) / 2));
            return;
          }
          if (dragX === null) return;
          at.yaw = Math.max(-TURN, Math.min(TURN, from.yaw - (e.clientX - dragX) / 300));
          // On a phone, up and down scrolls the page.
          if (e.pointerType === "mouse") at.lean = Math.max(LEAN.down, Math.min(LEAN.up, from.lean + (e.clientY - dragY) / 300));
          if (reduce) {
            room.setTurn(at.yaw, at.lean);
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
          const { x, y } = spot(e.clientX, e.clientY);
          if (decorOn.current) {
            // Rearranging: a tap picks a piece, then a ring moves it there.
            const res = room.decorTap(x, y);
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
          const hit = room.tap(x, y, now);
          if (hit?.room) return void told.current.onRoom?.(hit.room);
          if (hit?.call) told.current.onCall(hit.call);
          if (hit?.present) told.current.onPresent?.();
          else if (hit?.peek) setPeek((p) => !p);
          else if (hit) speak(hit.message);
        };
        const wheel = (e: WheelEvent) => {
          if (!e.ctrlKey && !e.metaKey) return; // plain scrolling still scrolls the page
          e.preventDefault();
          zoomer.current(room.getZoom() - e.deltaY * 0.01, spot(e.clientX, e.clientY));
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
        onScreen.current = {
          room,
          stop: () => {
            cancelAnimationFrame(raf);
            resize.disconnect();
            seen.disconnect();
            document.removeEventListener("visibilitychange", onHide);
            el.removeEventListener("pointerdown", down);
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            el.removeEventListener("wheel", wheel);
            redraw.current = () => {};
          },
        };
        // With a moment to spare, read the rest of the home, so any room opens at once.
        const spare = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData !== true;
        if (first && spare && isHomeRoom(opts.scene)) setTimeout(() => HOME_ROOMS.forEach(warmRoom), 1500);
      })
      .catch((error) => {
        console.error("[mini-me] live room failed", error);
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      setReady(false);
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
  return (
    <div
      ref={wrap}
      className="relative h-full w-full touch-pan-y select-none overflow-hidden"
      style={{ cursor: ready ? "grab" : "default" }}
      role="img"
      aria-label={label}
      data-testid="mini-me-live"
      data-ready={ready ? "true" : "false"}
      data-scene={whole ? "home" : scene}
      data-peek={peek ? "true" : "false"}
    >
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{ opacity: seen && !failed ? 1 : 0, background: sky ? `linear-gradient(${sky[0]}, ${sky[1]})` : undefined }}
        aria-hidden="true"
      />
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full transition-opacity duration-500"
        style={{ opacity: seen && !failed ? 1 : 0 }}
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed local picture, shown until the 3D room loads */}
      <img
        src={picture}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[4%] mx-auto h-[88%] w-auto object-contain transition-opacity duration-500"
        style={{ opacity: seen && !failed ? 0 : 1 }}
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
      {seen && !failed ? (
        <div className="absolute right-2.5 top-2.5 flex gap-1.5" onPointerDown={stop} data-testid="mini-me-views">
          {!whole ? (
            <button
              type="button"
              className={pill}
              style={pillStyle(pick === "above")}
              aria-pressed={pick === "above"}
              data-testid="mini-me-view-top"
              onClick={() => aim(pick === "above" ? (here ? "him" : "all") : "above")}
            >
              From above
            </button>
          ) : null}
          {!whole && canDecorate ? (
            <button type="button" className={pill} style={pillStyle(decorating)} aria-pressed={decorating} data-testid="mini-me-decorate" onClick={decorate}>
              {decorating ? "Done" : "Rearrange"}
            </button>
          ) : null}
          <button type="button" className={pill} style={pillStyle(false)} data-testid="mini-me-photo" onClick={photo}>
            Photo
          </button>
        </div>
      ) : null}
      {seen && !failed ? (
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5" onPointerDown={stop}>
          <button
            type="button"
            className={zoomPill}
            style={pillStyle(false)}
            disabled={whole}
            aria-label={pick === "all" ? "Zoom out to the whole home" : "Zoom out"}
            data-testid="mini-me-zoom-out"
            onClick={() => {
              // Close on him, then the whole room, then the whole home.
              const zoom = handle.current?.getZoom() ?? 1;
              zoomTo(zoom <= 0.02 ? -1 : Math.max(0, zoom - ZOOM_STEP));
            }}
          >
            −
          </button>
          <button
            type="button"
            className={zoomPill}
            style={pillStyle(false)}
            aria-label={whole ? "Zoom in to a room" : "Zoom in"}
            data-testid="mini-me-zoom-in"
            onClick={() => zoomTo(whole ? 1 : Math.min(ZOOM_TOP, (handle.current?.getZoom() ?? 1) + ZOOM_STEP))}
          >
            +
          </button>
        </div>
      ) : null}
      {live && whole ? (
        <p className={`${pill} pointer-events-none absolute bottom-2.5 left-2.5`} style={pillStyle(false)}>
          Tap a room to go in
        </p>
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
      {seen && !failed && here && !whole && cycle.length > 0 ? (
        <button
          type="button"
          className={`${pill} absolute bottom-2.5 left-2.5 max-w-[60%] text-left`}
          style={pillStyle(false)}
          onPointerDown={stop}
          onClick={() => aim("him")}
          disabled={pick === "him"}
          aria-live="polite"
          data-testid="mini-me-doing"
        >
          {doing ?? "On his way…"}
          {pick === "him" ? null : " · Find him ›"}
        </button>
      ) : null}
    </div>
  );
}

type RoomProps = Pick<Props, "mood" | "stage" | "building" | "pieces" | "cycle" | "scene" | "here" | "whole" | "present" | "index" | "from" | "call" | "alone" | "outfit" | "ana" | "wip">;
