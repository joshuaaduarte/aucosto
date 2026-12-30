"use client";

// Mini Josh's page: his apartment in 3D, with him in it when he's home (which
// room is on screen is up to mini-room.tsx). Shows his picture at once, then
// swaps in the live room when the models load (three.js loads here only).
//
// Getting around works like a model in CAD software (Josh, 2026-12-29: "just
// being able to move around the model smoother ... Smooth and fast"): drag to turn
// it all the way round, right drag or two fingers to slide it, wheel or pinch to
// zoom at the cursor (room-controls.ts has every way in). It's one place, not six
// pictures: move over to another room and that room comes alive, back off and
// you see the whole home, and the camera never jumps in between. Until you take
// hold the camera looks after itself: it follows him, and glides when a tab, a
// tap on a room or the stairs sends it somewhere. "Find him" or a double tap
// hands it back. Tapping him, Ana or Arlo gets a reaction; tapping a thing he
// uses sends him over to it; tapping the window peeks at the other half of the
// day. Without WebGL the picture stays.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Aim, LiveRoomHandle, Rig } from "./room-live-scene";
import { takeControls, type Controls } from "./room-controls";
import { placeFor } from "@/lib/mini-me-camera";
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
  /** To another room. `stay` = he can walk out without the view going after him. */
  onRoom?: (room: HomeRoom, stay?: boolean) => void;
  /** Backed off from a room: the whole home. */
  onHome?: () => void;
  /** The view was taken hold of (it stops following him), or given back. */
  onHold?: (held: boolean) => void;
  /** The view fills the screen. */
  full?: boolean;
  onFull?: (full: boolean) => void;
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

/** He moves at this pace when nobody is moving the view; while someone is, every frame the screen can show is drawn. */
const FRAME_MS = 1000 / 30;
/** One press of + or −. */
const PRESS = 1.4;
/** Slower than this while the view moves (ms a frame), and it's drawn smaller until it stops. */
const SLOW_MS = 21;
const SMALLEST = 0.5;
/** Shown until someone has moved the view once. */
const HINT_KEY = "mini-josh-moved";

/** Started as this file loads, so the 3D code comes down alongside the page instead of after it. */
const roomCode = typeof window === "undefined" ? null : import("./room-live-scene");
roomCode?.catch(() => {});

const pill = "rounded-full px-3 py-1 text-[0.75rem] font-semibold shadow-sm";
const zoomPill = "flex h-8 w-8 items-center justify-center rounded-full text-[1rem] font-semibold shadow-sm disabled:opacity-40 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10";
const pillStyle = (on: boolean) => ({ background: on ? "#3b3428" : "rgba(255,255,255,0.88)", color: on ? "#ffffff" : "#3b3428" });

export function MiniJoshLive({ mood, stage, building, pieces, picture, label, cycle, scene, here, whole = false, hisRoom = null, present = null, onRoom, onHome, onHold, full = false, onFull, index, from, call, alone, onLeave, onCall, outfit, ana, layout, wip = null, arriving, onPresent }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  /** The live room has shown at least once: between rooms it fades instead of going back to the picture. */
  const [seen, setSeen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [doing, setDoing] = useState<string | null>(cycle[index]?.label ?? null);
  /** What the camera is on by itself; null once someone has moved it. */
  const [pick, setPick] = useState<Aim | null>("him");
  const [hint, setHint] = useState<"mouse" | "touch" | null>(null);
  const [peek, setPeek] = useState(false);
  const [sky, setSky] = useState<[string, string] | null>(null);
  const [say, setSay] = useState<string | null>(null);
  const [canDecorate, setCanDecorate] = useState(false);
  const [decorating, setDecorating] = useState(false);
  /** The arrangement as it stands now (moves made here are ahead of the saved prop). */
  const arranged = useRef<Layout>(layout);
  const decorOn = useRef(false);
  const handle = useRef<LiveRoomHandle | null>(null);
  /** The camera, one for the whole visit: rooms come and go under it. */
  const rig = useRef<Rig>({ view: null, free: false, aim: "him", place: null });
  const controls = useRef<Controls | null>(null);
  /** The place is changing because the view moved there: leave the camera alone. */
  const carriedOver = useRef(false);
  const fullNow = useRef(full);
  /** The room that's up, for the hands and the clock. */
  const up = useRef<{ whole: boolean; scene: SceneKey } | null>(null);
  const redraw = useRef<() => void>(() => {});
  const tapped = useRef<(x: number, y: number, now: number) => void>(() => {});
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = JSON.stringify({ mood, stage, building, pieces, cycle, scene, here, whole, present, index, from, call, alone, outfit, ana, peek, wip });
  const told = useRef({ onPresent, onLeave, onCall, onRoom, onHome, onHold });
  const names = useRef<Partial<Record<HomeRoom, HTMLButtonElement | null>>>({});
  useEffect(() => {
    told.current = { onPresent, onLeave, onCall, onRoom, onHome, onHold };
    fullNow.current = full;
  }, [onPresent, onLeave, onCall, onRoom, onHome, onHold, full]);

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

  /** Hand the camera back: to him, the whole room, or straight down. */
  const aim = useCallback((next: Aim) => {
    if (!handle.current) return;
    controls.current?.stop();
    Object.assign(rig.current, { free: false, aim: next });
    setPick(next);
    if (next === "him") told.current.onHold?.(false);
    redraw.current();
  }, []);

  // The clock and the hands: started once, whatever room is up.
  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const live = () => handle.current;
    let raf = 0;
    let last = 0;
    let visible = true;
    // The rooms' names ride along as the home turns.
    const label = () => {
      const room = live();
      if (!room || !up.current?.whole) return;
      const { clientWidth: w, clientHeight: h } = el;
      for (const { room: name, x, y } of room.names()) {
        const tag = names.current[name];
        if (tag) Object.assign(tag.style, { transform: `translate(${(x * w).toFixed(1)}px, ${(y * h).toFixed(1)}px)`, visibility: "visible" });
      }
    };
    const draw = (now: number) => {
      live()?.frame(now);
      label();
    };
    redraw.current = () => {
      if (reduce) draw(0);
    };
    controls.current = takeControls(el, {
      room: live,
      rig: rig.current,
      full: () => fullNow.current,
      still: reduce,
      onGrab: () => {
        setPick(null);
        setHint(null);
        localStorage.setItem(HINT_KEY, "1");
        told.current.onHold?.(true);
      },
      onMove: () => {
        if (reduce) draw(0);
      },
      // The view has come to rest: whatever is in the middle of it is the room that's live.
      onRest: () => {
        const room = live();
        const at = up.current;
        const { view } = rig.current;
        if (!room || !at || !view || !isHomeRoom(at.scene)) return;
        const middle = room.under(0, 0);
        const now = at.whole ? "home" : at.scene;
        const next = placeFor(now, view.far, middle.room, room.reach());
        if (next === now || decorOn.current) return;
        carriedOver.current = true;
        if (next === "home") told.current.onHome?.();
        else told.current.onRoom?.(next, true);
      },
      onTap: (x, y, now) => tapped.current(x, y, now),
    });
    // How long frames take while the view moves decides how finely they're drawn.
    let scale = 1;
    let times: number[] = [];
    let before = Infinity;
    const pace = (since: number) => {
      if (since > 120 || times.push(since) < 12) return;
      const usual = times.sort((a, b) => a - b)[6]!;
      times = [];
      if (usual <= SLOW_MS || before === 0) return;
      // Drawing smaller didn't help: something else sets the pace (a phone saving power), so draw it sharp.
      if (usual > before * 0.93) {
        scale = 1;
        before = 0;
      } else if (scale > SMALLEST) {
        before = usual;
        scale = Math.max(SMALLEST, scale * 0.75);
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const room = live();
      if (!visible || !room) return;
      const since = now - last;
      const moving = (controls.current?.tick(Math.min(0.1, since / 1000), now) ?? false) || room.gliding();
      // A hair early is on time: waiting for the next one would halve the pace.
      if (!moving && since < FRAME_MS - 4) return;
      last = now;
      if (moving) pace(since);
      else times = [];
      room.sharpness(moving ? scale : 1);
      draw(now);
    };
    if (!reduce) raf = requestAnimationFrame(loop);
    const resize = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const room = live();
      if (!room || r.width < 1) return;
      room.resize(r.width, r.height);
      draw(reduce ? 0 : performance.now());
    });
    resize.observe(el);
    // Stop drawing when he's scrolled away or the tab is hidden.
    const inView = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting) && !document.hidden;
    });
    inView.observe(el);
    const onHide = () => {
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      cancelAnimationFrame(raf);
      controls.current?.close();
      controls.current = null;
      resize.disconnect();
      inView.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      redraw.current = () => {};
      // Leaving the page.
      handle.current?.dispose(true);
      handle.current = null;
      void roomCode?.then(({ leaveHome }) => leaveHome(cv)).catch(() => {});
    };
  }, []);

  // A tap on the picture.
  const lastTap = useRef(0);
  useEffect(() => {
    tapped.current = (x, y, now) => {
      const room = handle.current;
      if (!room) return;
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
      if (here && !whole && now - lastTap.current < 320) {
        // A double tap finds him again.
        lastTap.current = 0;
        return aim("him");
      }
      lastTap.current = now;
      const hit = room.tap(x, y, now);
      if (hit?.room) return onRoom?.(hit.room);
      if (hit?.call) onCall(hit.call);
      if (hit?.present) onPresent?.();
      else if (hit?.peek) setPeek((p) => !p);
      else if (hit) speak(hit.message);
    };
  }, [here, whole, speak, aim, onRoom, onCall, onPresent]);

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let disposed = false;
    const opts = JSON.parse(key) as RoomProps & { peek: boolean };
    const asleep = opts.cycle[opts.index]?.key === "sleeping";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Off toward the next room right away; it takes over on the way.
    const camera = rig.current;
    const place = opts.whole ? "home" : opts.scene;
    const carried = carriedOver.current;
    carriedOver.current = false;
    if (camera.place !== null && camera.place !== place && !carried) {
      controls.current?.stop();
      Object.assign(camera, { free: false, aim: opts.here && !opts.whole ? "him" : "all" });
      if (isHomeRoom(opts.scene)) handle.current?.headFor(place as HomeRoom | "home");
    }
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
          rig: camera,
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
        const first = !handle.current;
        handle.current?.dispose(true);
        handle.current = room;
        up.current = { whole: Boolean(opts.whole), scene: opts.scene };
        // The next room he'll walk into.
        const ahead = opts.cycle[(opts.index + 1) % opts.cycle.length];
        if (!reduce && ahead) warmRoom(STATION_SCENE[ahead.station]);
        // Something new pops into place: the camera goes over to it.
        if (news.length > 0) camera.free = false;
        if (news.length > 0 && arriving) arriving.current = [];
        setSky(light.backdrop);
        setCanDecorate(room.canDecorate);
        if (room.canDecorate && decorOn.current) room.setDecorate(true);
        else if (decorOn.current) {
          decorOn.current = false;
          setDecorating(false);
        }
        // The camera as it was left. A room without him is shown whole, and a place with no way
        // there from the last one (the office, the car, the park) starts from its usual view.
        const joined = camera.place !== null && (camera.place === place || (isHomeRoom(opts.scene) && (camera.place === "home" || isHomeRoom(camera.place as SceneKey))));
        if (!joined) camera.free = false;
        if ((!opts.here || opts.whole) && camera.aim === "him") camera.aim = "all";
        if (!joined || (reduce && !camera.free)) room.snap(first && !reduce);
        camera.place = place;
        setPick(camera.free ? null : camera.aim);
        if (reduce) redraw.current();
        setReady(true);
        setSeen(true);
        if (first && !localStorage.getItem(HINT_KEY)) setHint(window.matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");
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
  /** The bottom row, clear of the phone's home bar on the full screen. */
  const low = full ? "bottom-[calc(0.625rem+var(--safe-area-bottom))]" : "bottom-2.5";
  return (
    <div
      ref={wrap}
      className={`relative h-full w-full select-none overflow-hidden ${full ? "touch-none" : "touch-pan-y"} ${seen ? "cursor-grab data-[grabbed]:cursor-grabbing" : ""}`}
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
              className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold shadow-sm"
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
        <div className={`absolute flex gap-1.5 ${full ? "right-[0.625rem] top-[calc(0.625rem+var(--safe-area-top))]" : "right-2.5 top-2.5"}`} onPointerDown={stop} data-testid="mini-me-views">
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
          {onFull ? (
            <button type="button" className={pill} style={pillStyle(full)} aria-pressed={full} data-testid="mini-me-full" onClick={() => onFull(!full)}>
              {full ? "Close" : "Full screen"}
            </button>
          ) : null}
        </div>
      ) : null}
      {seen && !failed ? (
        <div className={`absolute right-2.5 flex items-center gap-1.5 ${low}`} onPointerDown={stop}>
          <button
            type="button"
            className={zoomPill}
            style={pillStyle(false)}
            aria-label="Zoom out"
            data-testid="mini-me-zoom-out"
            onClick={() => controls.current?.nudge(PRESS)}
          >
            −
          </button>
          <button
            type="button"
            className={zoomPill}
            style={pillStyle(false)}
            aria-label="Zoom in"
            data-testid="mini-me-zoom-in"
            onClick={() => controls.current?.nudge(1 / PRESS)}
          >
            +
          </button>
        </div>
      ) : null}
      {live && hint ? (
        <p
          className={`${pill} pointer-events-none absolute left-1/2 top-12 w-max max-w-[92%] -translate-x-1/2 text-center`}
          style={{ ...pillStyle(false), marginTop: full ? "var(--safe-area-top)" : undefined }}
          data-testid="mini-me-hint"
        >
          {hint === "mouse" ? "Drag to turn · right-drag to slide · scroll or pinch to zoom" : "Drag to turn · two fingers to slide and zoom"}
        </p>
      ) : null}
      {live && whole ? (
        <button
          type="button"
          className={`${pill} absolute left-2.5 text-left ${low}`}
          style={pillStyle(false)}
          onPointerDown={stop}
          onClick={() => aim("all")}
          disabled={pick !== null}
          data-testid="mini-me-fit"
        >
          {pick === null ? "Show all of it ›" : "Tap a room to go in"}
        </button>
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
          className={`${pill} absolute left-2.5 max-w-[60%] text-left ${low}`}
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
