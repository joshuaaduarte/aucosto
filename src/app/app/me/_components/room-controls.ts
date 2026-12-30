// The hands on Mini Josh's world: mouse, trackpad and fingers, read the way CAD
// software reads them. The sums are in src/lib/mini-me-camera.ts; this turns
// what the hand did into a new view at once, with nothing easing in between,
// and lets go of it with a short glide.
//
//   mouse      drag turns · right, middle or shift + drag slides · wheel zooms
//   trackpad   drag turns · two fingers slide · pinch zooms
//   touch      one finger turns · two fingers slide, pinch and twist
//
// The page has to scroll too. Beside the page a wheel or two-finger swipe only
// moves the view once you've pressed on it (until the pointer leaves), and one
// finger up and down scrolls the page. On the full screen everything is the
// view's. One set of hands lasts the whole visit, so a drag carries on while one
// room takes over from another.

import { depthOf, hold, orbit, slide, twist, zoom, type Vec } from "@/lib/mini-me-camera";
import type { LiveRoomHandle, Rig } from "./room-live-scene";

/** A drag across the picture's height turns the view this far (radians). */
const TURN = 4.4;
/** A wheel notch, a pinch and a button press, as how much nearer or farther. */
const NOTCH = 0.0026;
const PINCH = 0.011;
/** How fast a wheel notch is taken up, and how fast a let-go view stops (shares per second). */
const TAKE_UP = 20;
const STOP = 6.5;
/** Moving less than this is a tap (px). */
const SLOP = 4;
/** The hands are off it after this long without a move (ms). */
const REST = 220;

export type Controls = {
  /** Move the view on by itself: what's left of a glide or a wheel notch. True while it moves. */
  tick: (dt: number, now: number) => boolean;
  /** Nearer (times < 1) or farther, round the middle of the picture. */
  nudge: (times: number) => void;
  /** Drop whatever is still gliding. */
  stop: () => void;
  close: () => void;
};

type Hooks = {
  room: () => LiveRoomHandle | null;
  rig: Rig;
  /** The view fills the screen: every wheel and finger is for it. */
  full: () => boolean;
  /** Reduced motion: no glides. */
  still: boolean;
  onGrab: () => void;
  onMove: () => void;
  onRest: () => void;
  /** A tap that wasn't a drag, at -1..1 (up positive). */
  onTap: (x: number, y: number, now: number) => void;
};

type Touch = { x: number; y: number };

export function takeControls(el: HTMLElement, { room, rig, full, still, onGrab, onMove, onRest, onTap }: Hooks): Controls {
  const touches = new Map<number, Touch>();
  let how: "turn" | "slide" | null = null;
  let kind = "mouse";
  let downAt = 0;
  let start: Touch = { x: 0, y: 0 };
  let dragging = false;
  /** Two or more fingers were down: letting go of them is never a tap. */
  let many = false;
  let grabbed: Vec | null = null;
  /** The wheel is for the view: it was pressed, and the pointer hasn't left since. */
  let held = false;
  let wheelAt = 0;
  let wheelPad = false;
  let wheelPoint: Vec | null = null;
  let wheelSpot: Touch = { x: 0, y: 0 };
  let toZoom = 0;
  /** Speed of the last moves: turning (radians per second) and sliding (shares of the height). */
  let speed = { yaw: 0, rise: 0, x: 0, y: 0 };
  let movedAt = 0;
  let restless = false;
  let twisted = 0;

  const spot = (x: number, y: number) => {
    const r = el.getBoundingClientRect();
    return { x: ((x - r.left) / r.width) * 2 - 1, y: 1 - ((y - r.top) / r.height) * 2, height: r.height };
  };
  const pointAt = (x: number, y: number): Vec | null => {
    const at = spot(x, y);
    return room()?.under(at.x, at.y).at ?? null;
  };
  const moved = () => {
    if (!rig.free) {
      rig.free = true;
      onGrab();
    }
    movedAt = performance.now();
    restless = true;
    onMove();
  };
  /** Weighted toward the newest move, so a drag that stopped before letting go doesn't glide. */
  const keepSpeed = (dt: number, next: typeof speed) => {
    const k = Math.min(1, dt * 18);
    for (const key of ["yaw", "rise", "x", "y"] as const) speed[key] += (next[key] / Math.max(dt, 0.001) - speed[key]) * k;
  };
  const noSpeed = () => {
    speed = { yaw: 0, rise: 0, x: 0, y: 0 };
  };
  /** Slide, but never lose the place off the side. */
  const slid = (x: number, y: number) => {
    const live = room();
    if (rig.view && live) rig.view = hold(slide(rig.view, x, y, grabbed ? Math.max(1, depthOf(rig.view, grabbed)) : undefined), live.reach().bounds, rig.view);
  };
  const turnBy = (dx: number, dy: number, height: number, dt: number) => {
    const live = room();
    if (!rig.view || !live) return;
    const yaw = (-dx / height) * TURN * live.side;
    const rise = (dy / height) * TURN * 0.7;
    rig.view = orbit(rig.view, yaw, rise);
    keepSpeed(dt, { yaw, rise, x: 0, y: 0 });
    moved();
  };
  const slideBy = (dx: number, dy: number, height: number, dt: number) => {
    const live = room();
    if (!rig.view || !live) return;
    const x = (dx / height) * live.side;
    const y = -dy / height;
    slid(x, y);
    keepSpeed(dt, { yaw: 0, rise: 0, x, y });
    moved();
  };
  const zoomBy = (times: number, at: Vec | null) => {
    const live = room();
    if (!rig.view || !live || !at) return;
    rig.view = zoom(rig.view, times, at, live.reach().farthest);
    moved();
  };
  const middle = () => {
    const [a, b] = [...touches.values()];
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x) } : null;
  };

  let lastMove = 0;
  const down = (e: PointerEvent) => {
    // Buttons over the view are not hands on it.
    if (e.target instanceof Element && e.target.closest("button, a")) return;
    if (e.button === 1) e.preventDefault(); // no page scrolling from the wheel button
    held = true;
    toZoom = 0;
    noSpeed();
    kind = e.pointerType;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastMove = performance.now();
    if (touches.size === 1) {
      many = false;
      dragging = false;
      start = { x: e.clientX, y: e.clientY };
      downAt = lastMove;
      how = e.button === 1 || e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey ? "slide" : "turn";
      grabbed = how === "slide" ? pointAt(e.clientX, e.clientY) : null;
    } else if (touches.size === 2) {
      many = true;
      twisted = 0;
      const m = middle()!;
      grabbed = pointAt(m.x, m.y);
    }
  };
  const move = (e: PointerEvent) => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    const now = performance.now();
    const dt = Math.max(0.001, (now - lastMove) / 1000);
    const { height } = el.getBoundingClientRect();
    if (touches.size >= 2) {
      const was = middle()!;
      t.x = e.clientX;
      t.y = e.clientY;
      const is = middle()!;
      if (was.gap > 0 && is.gap > 0) zoomBy(was.gap / is.gap, grabbed);
      let angle = is.angle - was.angle;
      if (angle > Math.PI) angle -= Math.PI * 2;
      if (angle < -Math.PI) angle += Math.PI * 2;
      twisted += angle;
      // Fingers always turn a little while they pinch: only a real twist counts.
      const live = room();
      if (Math.abs(twisted) > 0.16 && rig.view && grabbed && live) rig.view = twist(rig.view, angle * live.side, grabbed);
      slideBy(is.x - was.x, is.y - was.y, height, dt);
      lastMove = now;
      return;
    }
    if (!dragging) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= SLOP) return;
      dragging = true;
      el.dataset.grabbed = "true";
      // Carry on from here, so passing the tap's leeway isn't a jump.
      t.x = e.clientX;
      t.y = e.clientY;
      lastMove = now;
      return;
    }
    const [dx, dy] = [e.clientX - t.x, e.clientY - t.y];
    t.x = e.clientX;
    t.y = e.clientY;
    lastMove = now;
    if (how === "slide") slideBy(dx, dy, height, dt);
    // Beside the page, one finger up and down scrolls it.
    else turnBy(dx, kind === "touch" && !full() ? 0 : dy, height, dt);
  };
  const up = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    if (touches.size > 0) {
      // One finger still down after a pinch: it turns the view from here.
      how = "turn";
      dragging = true;
      noSpeed();
      return;
    }
    delete el.dataset.grabbed;
    const now = performance.now();
    if (still || now - lastMove > 60) noSpeed();
    const tapped = !many && !dragging && how === "turn" && e.type !== "pointercancel" && now - downAt < 400;
    how = null;
    dragging = false;
    if (tapped) {
      const at = spot(e.clientX, e.clientY);
      onTap(at.x, at.y, now);
    }
  };
  const wheel = (e: WheelEvent) => {
    const pinch = e.ctrlKey || e.metaKey;
    if (!pinch && !held && !full()) return; // the page scrolls
    e.preventDefault();
    if (touches.size > 0) return;
    const now = performance.now();
    if (now - wheelAt > 250) {
      // A new run of the wheel. A trackpad (or a touch mouse) sends smooth steps, a wheel sends notches.
      const old = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      wheelPad = e.deltaMode === 0 && (e.deltaX !== 0 || old === e.deltaY * -3);
      wheelPoint = null;
    }
    wheelAt = now;
    if (!wheelPoint || Math.hypot(e.clientX - wheelSpot.x, e.clientY - wheelSpot.y) > 6) {
      wheelPoint = pointAt(e.clientX, e.clientY);
      wheelSpot = { x: e.clientX, y: e.clientY };
    }
    noSpeed();
    if (pinch) zoomBy(Math.exp(Math.max(-40, Math.min(40, e.deltaY)) * PINCH), wheelPoint);
    else if (wheelPad) {
      grabbed = wheelPoint;
      slideBy(-e.deltaX, -e.deltaY, el.getBoundingClientRect().height, 1);
      // The point moved with the view: find it again under a cursor that stayed put.
      wheelPoint = null;
      noSpeed();
    } else {
      const lines = e.deltaMode === 1 ? 30 : 1;
      toZoom += Math.sign(e.deltaY) * Math.max(40, Math.min(110, Math.abs(e.deltaY * lines))) * NOTCH;
      moved();
      if (still) finishZoom(1);
    }
  };
  const finishZoom = (k: number) => {
    const part = Math.abs(toZoom) < 0.002 ? toZoom : toZoom * k;
    toZoom -= part;
    zoomBy(Math.exp(part), wheelPoint);
  };
  // Safari sends a trackpad pinch its own way.
  let gesture = 1;
  const pinchStart = (e: Event) => {
    e.preventDefault();
    gesture = 1;
    const at = e as MouseEvent;
    if (touches.size === 0) wheelPoint = pointAt(at.clientX, at.clientY);
  };
  const pinchMove = (e: Event) => {
    e.preventDefault();
    const { scale } = e as Event & { scale: number };
    if (touches.size === 0 && scale > 0) zoomBy(gesture / scale, wheelPoint);
    gesture = scale;
  };
  const leave = () => {
    if (touches.size === 0) held = false;
  };
  const noMenu = (e: Event) => e.preventDefault();
  /** Two fingers are the view's, never a page scroll. */
  const twoFingers = (e: TouchEvent) => {
    if (e.touches.length > 1 && e.cancelable) e.preventDefault();
  };

  el.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", leave);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("contextmenu", noMenu);
  el.addEventListener("touchstart", twoFingers, { passive: false });
  el.addEventListener("touchmove", twoFingers, { passive: false });
  el.addEventListener("gesturestart", pinchStart);
  el.addEventListener("gesturechange", pinchMove);

  return {
    tick: (dt, now) => {
      if (!rig.free) {
        toZoom = 0;
        noSpeed();
        restless = false;
        return false;
      }
      if (toZoom !== 0) finishZoom(1 - Math.exp(-dt * TAKE_UP));
      const live = room();
      if (touches.size === 0 && rig.view && live && Math.hypot(speed.yaw, speed.rise, speed.x * 3, speed.y * 3) > 0.04) {
        rig.view = orbit(rig.view, speed.yaw * dt, speed.rise * dt);
        if (speed.x || speed.y) slid(speed.x * dt, speed.y * dt);
        const k = Math.exp(-dt * STOP);
        speed = { yaw: speed.yaw * k, rise: speed.rise * k, x: speed.x * k, y: speed.y * k };
        movedAt = now;
      }
      const moving = touches.size > 0 || now - movedAt < REST;
      if (!moving && restless) {
        restless = false;
        noSpeed();
        onRest();
      }
      return moving;
    },
    nudge: (times) => {
      const live = room();
      if (!rig.view || !live) return;
      wheelPoint = live.under(0, 0).at;
      toZoom += Math.log(times);
      moved();
      if (still) finishZoom(1);
    },
    stop: () => {
      toZoom = 0;
      noSpeed();
    },
    close: () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", noMenu);
      el.removeEventListener("touchstart", twoFingers);
      el.removeEventListener("touchmove", twoFingers);
      el.removeEventListener("gesturestart", pinchStart);
      el.removeEventListener("gesturechange", pinchMove);
    },
  };
}
