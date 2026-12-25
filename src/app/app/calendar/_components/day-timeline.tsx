"use client";

// Planned vs actual on a shared hour axis. One day = one column (planned +
// tracked lanes); the 2D/3D/W views simply render the same column N times
// against one shared y-axis. All positioning math lives in ../_lib/timeline.ts
// (pure, tested); drag-to-create lives in ./timeline-lane.tsx.

import { BlockMovedToast } from "./block-moved-toast";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LinkableTask } from "../../time/entry-editor";
import { hiddenActualLabels, type DayTimelineModel } from "../_lib/timeline";
import { TimelineLane } from "./timeline-lane";
import type { TimelineBlockPayload } from "./timeline-block";
import type { PickableCategory } from "./category-picker";
import { ViewSelector, type CalendarView } from "./view-selector";
import { MobileDateStrip } from "./mobile-date-strip";
import { Card, SegmentedButtons } from "@/components/ui";

const PX_PER_HOUR = 44;
// The phone's one-day pager gets more room per hour, so a 22-minute block
// (the shortest the layout draws, see MIN_BLOCK_MINUTES) is ~24px: tall
// enough for its title and a thumb, without spilling onto the next block.
const MOBILE_PX_PER_HOUR = 64;
const HEADER_PX = 26;
/** One line of all-day chips (or the sleep line). */
const EXTRAS_LINE_PX = 30;

function extrasCount(model: DayTimelineModel, multiDay: boolean): number {
  return model.allDay.length + (!multiDay && model.sleep ? 1 : 0);
}
const SWIPE_THRESHOLD = 40; // px of horizontal travel before a swipe commits
// Ease-out-quad: snappy without being abrupt. Used for both commit + snap-back.
const SWIPE_TRANSITION = "transform 280ms cubic-bezier(0.25, 0.46, 0.45, 0.94)";

// Mobile pager: a 3-wide track (prev · current · next), each panel 1/3 of the
// track. Centring the current panel parks the track at -1/3 of its own width.
const PAGER_CENTER = "translateX(-33.3333%)";
const PAGER_PREV = "translateX(0)";
const PAGER_NEXT = "translateX(-66.6667%)";

// useLayoutEffect warns during SSR; this client component is server-rendered,
// so fall back to useEffect on the server and use the layout variant in the
// browser (needed: the pager re-centres synchronously, before paint).
const useIsoLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA"); // YYYY-MM-DD, local
}

export type CalendarLayer = "both" | "plan" | "actual";
const LAYER_KEY = "aucosto.calendar.layer";

const LAYERS: { id: CalendarLayer; label: string }[] = [
  { id: "both", label: "Both" },
  { id: "plan", label: "Plan" },
  { id: "actual", label: "Actual" },
];

function LayerSwitch({
  layer,
  onChange,
}: {
  layer: CalendarLayer;
  onChange: (layer: CalendarLayer) => void;
}) {
  return (
    <SegmentedButtons
      aria-label="Show"
      value={layer}
      onChange={onChange}
      options={LAYERS.map((option) => ({ value: option.id, label: option.label }))}
      data-testid="calendar-layer-switch"
    />
  );
}

export type CalendarColumn = {
  /** YYYY-MM-DD for this column. */
  dayIso: string;
  weekday: string; // "Fri"
  dayNum: number; // 13
  isToday: boolean;
  /** After today: nothing can have been tracked yet. */
  isFuture: boolean;
  /** Saturday or Sunday — dimmed in week/5d views. */
  isWeekend: boolean;
  model: DayTimelineModel;
};

export type CalendarTimelineNav = {
  prevHref: string;
  nextHref: string;
  todayHref: string;
  rangeLabel: string;
  isToday: boolean;
};

export function CalendarTimeline({
  view,
  hasExplicitView,
  anchorDay,
  today,
  columns,
  mobilePanels,
  payloads,
  tasks,
  categories,
  nav,
}: {
  view: CalendarView;
  hasExplicitView: boolean;
  anchorDay: string;
  /** Today, YYYY-MM-DD — drives the mobile date strip's dot indicator. */
  today: string;
  columns: CalendarColumn[];
  /** Mobile-only triple-panel pager: [previous, current, next] day, sharing
      one y-axis so swipes between them are instant and pre-rendered. */
  mobilePanels: CalendarColumn[];
  payloads: Record<string, TimelineBlockPayload>;
  tasks: LinkableTask[];
  /** TimeCategory options for the block create/edit sheets. */
  categories: PickableCategory[];
  nav: CalendarTimelineNav;
}) {
  const router = useRouter();

  // Week view is too dense for phones: fall back to 3 columns + a hint.
  const [isNarrow, setIsNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Mobile (< md): always single-day, no view selector, swipe-navigable.
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Touch devices get swipe-to-navigate; mouse devices keep drag-to-create.
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setIsTouch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const prevDayHref = `/app/calendar?view=1d&day=${shiftIso(anchorDay, -1)}`;
  const nextDayHref = `/app/calendar?view=1d&day=${shiftIso(anchorDay, 1)}`;
  const todayDayHref = `/app/calendar?view=1d`;
  // Which layers show: the plan and what really happened side by side, or
  // either one alone at full width. Remembered per device.
  const [layer, setLayer] = useState<CalendarLayer>("both");
  useEffect(() => {
    const saved = window.localStorage.getItem(LAYER_KEY);
    if (saved === "both" || saved === "plan" || saved === "actual") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from storage after hydration
      setLayer(saved);
    }
  }, []);
  const changeLayer = (next: CalendarLayer) => {
    setLayer(next);
    window.localStorage.setItem(LAYER_KEY, next);
  };

  // Swipe-to-navigate (touch only). The drag is driven by *direct DOM
  // mutation* — never React state — so the finger-follow runs at 60fps on the
  // compositor with zero re-renders. Vertical gestures fall through to normal
  // page scroll (touch-action: pan-y). Sign convention: a left swipe (dx < 0)
  // goes to the next day; right swipe to the previous.
  const swipeRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const axisRef = useRef<"h" | "v" | null>(null);
  const pendingDirRef = useRef(0);
  const animatingRef = useRef(false);

  // After a committed swipe navigates and the new day's content mounts, slide
  // it in from the parked off-screen edge for a true pager feel.
  useEffect(() => {
    const dir = pendingDirRef.current;
    if (dir === 0) return;
    pendingDirRef.current = 0;
    const el = swipeRef.current;
    if (!el) {
      animatingRef.current = false;
      return;
    }
    // el is parked at ±100% (off-screen, holding the freshly-mounted day).
    // Two frames of settle, then transition it home.
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.transition = SWIPE_TRANSITION;
        el.style.transform = "translateX(0)";
      });
    });
    const settle = (event: TransitionEvent) => {
      if (event.target !== el || event.propertyName !== "transform") return;
      el.removeEventListener("transitionend", settle);
      el.style.transition = "none";
      el.style.transform = "translateX(0)";
      animatingRef.current = false;
    };
    el.addEventListener("transitionend", settle);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("transitionend", settle);
    };
  }, [anchorDay]);

  // Warm the adjacent days so a committed swipe lands with minimal blank.
  useEffect(() => {
    if (!isTouch) return;
    router.prefetch(prevDayHref);
    router.prefetch(nextDayHref);
  }, [isTouch, prevDayHref, nextDayHref, router]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isTouch || animatingRef.current) return;
    startRef.current = { x: e.clientX, y: e.clientY };
    axisRef.current = null;
    const el = swipeRef.current;
    if (el) el.style.transition = "none"; // follow the finger 1:1, no easing
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (axisRef.current === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      axisRef.current = Math.abs(dx) > Math.abs(dy) * 1.5 ? "h" : "v";
    }
    if (axisRef.current === "h") {
      const el = swipeRef.current;
      if (el) el.style.transform = `translateX(${dx}px)`; // direct DOM, no setState
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    const wasHorizontal = axisRef.current === "h";
    startRef.current = null;
    axisRef.current = null;
    const el = swipeRef.current;
    if (!el) return;

    const committed =
      wasHorizontal &&
      Math.abs(dx) > SWIPE_THRESHOLD &&
      Math.abs(dx) > Math.abs(dy) * 1.5;

    if (!committed) {
      // Snap back to centre with the same easing.
      el.style.transition = SWIPE_TRANSITION;
      el.style.transform = "translateX(0)";
      return;
    }

    // Commit: slide the current day fully off-screen, then on transitionend
    // park the container on the opposite edge and navigate. The [anchorDay]
    // effect slides the new day in once it mounts.
    animatingRef.current = true;
    const dir = dx < 0 ? -1 : 1; // -1 = next day, +1 = previous day
    const outPct = dir === -1 ? -100 : 100;
    el.style.transition = SWIPE_TRANSITION;
    el.style.transform = `translateX(${outPct}%)`;
    pendingDirRef.current = dir;
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== el || event.propertyName !== "transform") return;
      el.removeEventListener("transitionend", onEnd);
      el.style.transition = "none";
      el.style.transform = `translateX(${-outPct}%)`; // park opposite, off-screen
      router.push(dir === -1 ? nextDayHref : prevDayHref, { scroll: false });
    };
    el.addEventListener("transitionend", onEnd);
  };
  const onPointerCancel = () => {
    startRef.current = null;
    axisRef.current = null;
    const el = swipeRef.current;
    if (el) {
      el.style.transition = SWIPE_TRANSITION;
      el.style.transform = "translateX(0)";
    }
  };

  // ── Mobile triple-panel pager ──────────────────────────────────────────
  // prev/current/next are already rendered side by side, so a committed swipe
  // just slides the track to the neighbour (instant — no fetch). Only after the
  // slide settles do we router.push to re-hydrate fresh prev/next data; the
  // re-centre is invisible because the new centre panel holds the exact day
  // that was just slid into view.
  const pagerRef = useRef<HTMLDivElement>(null);
  const pagerStartRef = useRef<{ x: number; y: number } | null>(null);
  const pagerAxisRef = useRef<"h" | "v" | null>(null);
  const pagerAnimatingRef = useRef(false);

  // Snap the track back to centre whenever the day settles — after a committed
  // swipe's router.push lands, or after any external nav (arrows, date strip).
  // No animation: the freshly-mounted centre panel already shows the right day.
  useIsoLayoutEffect(() => {
    const el = pagerRef.current;
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = PAGER_CENTER;
    pagerAnimatingRef.current = false;
  }, [anchorDay]);

  const onPagerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pagerAnimatingRef.current) return;
    pagerStartRef.current = { x: e.clientX, y: e.clientY };
    pagerAxisRef.current = null;
    const el = pagerRef.current;
    if (el) el.style.transition = "none"; // follow the finger 1:1
  };
  const onPagerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pagerStartRef.current) return;
    const dx = e.clientX - pagerStartRef.current.x;
    const dy = e.clientY - pagerStartRef.current.y;
    if (
      pagerAxisRef.current === null &&
      (Math.abs(dx) > 8 || Math.abs(dy) > 8)
    ) {
      pagerAxisRef.current = Math.abs(dx) > Math.abs(dy) * 1.5 ? "h" : "v";
    }
    if (pagerAxisRef.current === "h") {
      const el = pagerRef.current;
      // Centre is -33.3333% of the track's own width; offset by the px drag.
      if (el) el.style.transform = `translateX(calc(-33.3333% + ${dx}px))`;
    }
  };
  const onPagerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pagerStartRef.current) return;
    const dx = e.clientX - pagerStartRef.current.x;
    const dy = e.clientY - pagerStartRef.current.y;
    const wasHorizontal = pagerAxisRef.current === "h";
    pagerStartRef.current = null;
    pagerAxisRef.current = null;
    const el = pagerRef.current;
    if (!el) return;

    const committed =
      wasHorizontal &&
      Math.abs(dx) > SWIPE_THRESHOLD &&
      Math.abs(dx) > Math.abs(dy) * 1.5;

    if (!committed) {
      el.style.transition = SWIPE_TRANSITION;
      el.style.transform = PAGER_CENTER;
      return;
    }

    // Commit: slide to the neighbour panel (already rendered), then on
    // transitionend re-hydrate via router.push. The [anchorDay] layout effect
    // re-centres once the new day mounts.
    pagerAnimatingRef.current = true;
    const dir = dx < 0 ? -1 : 1; // -1 = next day, +1 = previous day
    el.style.transition = SWIPE_TRANSITION;
    el.style.transform = dir === -1 ? PAGER_NEXT : PAGER_PREV;
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== el || event.propertyName !== "transform") return;
      el.removeEventListener("transitionend", onEnd);
      router.push(dir === -1 ? nextDayHref : prevDayHref, { scroll: false });
    };
    el.addEventListener("transitionend", onEnd);
  };
  const onPagerCancel = () => {
    pagerStartRef.current = null;
    pagerAxisRef.current = null;
    const el = pagerRef.current;
    if (el) {
      el.style.transition = SWIPE_TRANSITION;
      el.style.transform = PAGER_CENTER;
    }
  };

  const weekOnPhone = view === "w" && isNarrow && !isMobile;
  const displayColumns = isMobile
    ? columns.slice(0, 1)
    : weekOnPhone
      ? columns.slice(0, 3)
      : columns;
  const multiDay = displayColumns.length > 1;

  // Compact blocks (thin colour strip + single line, hover for details) kick in
  // whenever columns are narrow — i.e. any multi-day view. 1D stays full.
  const compact = multiDay;
  // Weekend dimming only reads as signal in the week-grain views.
  const showWeekend = view === "w" || view === "5d";
  // Desktop (mouse) multi-day views scroll horizontally with a min column width
  // rather than squishing. Touch keeps the swipe-driven grid; the swipe
  // container's will-change: transform would fight a horizontal scroller.
  const horizontalScroll = !isTouch && multiDay;
  const minColPx = view === "w" || view === "5d" ? 140 : 160;

  const base = displayColumns[0]?.model;
  const hours = base
    ? (base.windowEnd.getTime() - base.windowStart.getTime()) / 3_600_000
    : 15;
  const height = Math.round(hours * PX_PER_HOUR);
  const hourMarks = base?.hourMarks ?? [];

  // Mobile pager axis: all three panels share one window, so the centre
  // panel's model drives the fixed hour axis on the left.
  const mobileBase = mobilePanels[1]?.model ?? mobilePanels[0]?.model;
  const mobileHours = mobileBase
    ? (mobileBase.windowEnd.getTime() - mobileBase.windowStart.getTime()) /
      3_600_000
    : 15;
  const mobileHeight = Math.round(mobileHours * MOBILE_PX_PER_HOUR);
  const mobileHourMarks = mobileBase?.hourMarks ?? [];

  // All-day chips + last night's sleep sit between the header and the grid.
  // Every column reserves the same height so the grids (and the hour axis)
  // stay lined up.
  const mobileExtrasPx = mobilePanels.some((panel) => extrasCount(panel.model, false) > 0)
    ? EXTRAS_LINE_PX
    : 0;
  const extrasPx = multiDay
    ? Math.max(0, ...displayColumns.map((c) => extrasCount(c.model, true))) * EXTRAS_LINE_PX
    : displayColumns.some((c) => extrasCount(c.model, false) > 0)
      ? EXTRAS_LINE_PX
      : 0;

  return (
    <Card as="section" padding="none" className="p-4 sm:p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <LayerSwitch layer={layer} onChange={changeLayer} />
        <BlockMovedToast />
        <div className="flex items-center gap-2">
          {/* Phones: the timeline is single-day; the agenda list is one tap away. */}
          <Link href="/app/calendar/month" className="btn-ghost text-[0.75rem] md:hidden">
            Agenda
          </Link>
          {/* View selector — tablet/desktop only; mobile is always single-day. */}
          <div className="hidden md:block">
            <ViewSelector
              view={view}
              anchorDay={anchorDay}
              hasExplicitView={hasExplicitView}
            />
          </div>

          {/* Desktop nav: steps by the active view's span. */}
          <div className="hidden items-center gap-1.5 md:flex">
            <Link
              href={nav.prevHref}
              scroll={false}
              aria-label="Previous"
              className="btn-icon rounded-md border"
              style={{ borderColor: "var(--border-faint)" }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M7.5 2.5 4 6l3.5 3.5" />
              </svg>
            </Link>
            <Link
              href={nav.nextHref}
              scroll={false}
              aria-label="Next"
              className="btn-icon rounded-md border"
              style={{ borderColor: "var(--border-faint)" }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4.5 2.5 8 6 4.5 9.5" />
              </svg>
            </Link>
            {!nav.isToday ? (
              <Link href={nav.todayHref} scroll={false} className="btn-ghost h-8 px-2.5 text-[0.75rem]">
                Today
              </Link>
            ) : null}
          </div>

          {/* Mobile nav: steps one day at a time, forcing single-day view. */}
          <div className="flex items-center gap-1.5 md:hidden">
            <Link
              href={prevDayHref}
              scroll={false}
              aria-label="Previous day"
              className="btn-icon rounded-md border"
              style={{ borderColor: "var(--border-faint)" }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M7.5 2.5 4 6l3.5 3.5" />
              </svg>
            </Link>
            <Link
              href={nextDayHref}
              scroll={false}
              aria-label="Next day"
              className="btn-icon rounded-md border"
              style={{ borderColor: "var(--border-faint)" }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4.5 2.5 8 6 4.5 9.5" />
              </svg>
            </Link>
            {anchorDay !== today ? (
              <Link href={todayDayHref} scroll={false} className="btn-ghost h-8 px-2.5 text-[0.75rem]">
                Today
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <MobileDateStrip anchorDay={anchorDay} today={today} />

      {weekOnPhone ? (
        <p
          className="mb-3 rounded-md px-3 py-2 text-[0.75rem]"
          style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }}
        >
          Week view works best on larger screens — showing 3 days here.
        </p>
      ) : null}

      {isMobile ? (
        // Triple-panel pager: fixed hour axis on the left, a 3-wide track
        // (prev · current · next) clipped to one panel. Swipes slide the track;
        // the neighbours are pre-rendered, so there's no fetch gap.
        <div className="flex gap-2 sm:gap-3">
          <div
            className="flex shrink-0 flex-col p-1"
            style={{ width: "2.5rem" }}
          >
            <div style={{ height: HEADER_PX + mobileExtrasPx }} />
            <div className="relative" style={{ height: mobileHeight }}>
              {mobileHourMarks.map((mark) => (
                <span
                  key={mark.hour}
                  className="absolute right-1 -translate-y-1/2 whitespace-nowrap text-[0.625rem] tabular"
                  style={{ top: `${mark.topPct}%`, color: "var(--text-faint)" }}
                >
                  {mark.label}
                </span>
              ))}
            </div>
          </div>

          {/* Clip the 300%-wide track down to one visible panel. */}
          <div className="min-w-0 flex-1 overflow-hidden">
            <div
              ref={pagerRef}
              className="flex"
              onPointerDown={isTouch ? onPagerDown : undefined}
              onPointerMove={isTouch ? onPagerMove : undefined}
              onPointerUp={isTouch ? onPagerUp : undefined}
              onPointerCancel={isTouch ? onPagerCancel : undefined}
              style={{
                width: "300%",
                transform: PAGER_CENTER,
                touchAction: isTouch ? "pan-y" : undefined,
                willChange: "transform",
              }}
            >
              {mobilePanels.map((panel) => (
                // Explicit 1/3-of-track width + min-w-0 so a panel can never be
                // widened by its content's min-content size (flexbox's auto
                // minimum). If panels could expand unevenly, PAGER_CENTER's
                // track-relative translate would park each day at a different
                // pixel offset — making the centred empty-state text jump
                // horizontally between swipes. The literal 33.3333% matches the
                // PAGER_* transform constants exactly (w-1/3 = 33.3333333%).
                <div
                  key={panel.dayIso}
                  className="w-[33.3333%] shrink-0 min-w-0"
                >
                  <DayColumn
                    column={panel}
                    height={mobileHeight}
                    hourMarks={mobileHourMarks}
                    multiDay={false}
                    extrasPx={mobileExtrasPx}
                    compact={false}
                    weekend={false}
                    allowCreate={false}
                    payloads={payloads}
                    tasks={tasks}
                    categories={categories}
                    layer={layer}
                    overlay
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : horizontalScroll ? (
        // Desktop multi-day: horizontal scroll with a min column width so days
        // never squish. The hour axis is sticky-left so it stays pinned while
        // the columns scroll beneath it. Scrollbar hidden (no-scrollbar) for a
        // clean trackpad scroll.
        <div
          className="no-scrollbar overflow-x-auto"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          <div className="flex">
            {/* Sticky hour axis — pinned to the left edge of the scroll
                viewport, opaque page background so columns scroll cleanly
                beneath it. */}
            <div
              className="sticky left-0 z-10 flex shrink-0 flex-col p-1"
              style={{ width: "2.5rem", background: "var(--bg-page)" }}
            >
              <div style={{ height: HEADER_PX + extrasPx }} />
              <div className="relative" style={{ height }}>
                {hourMarks.map((mark) => (
                  <span
                    key={mark.hour}
                    className="absolute right-1 -translate-y-1/2 whitespace-nowrap text-[0.625rem] tabular"
                    style={{ top: `${mark.topPct}%`, color: "var(--text-faint)" }}
                  >
                    {mark.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Columns grow to fill when there's room (flex-1) but never shrink
                below minColPx — past that the row overflows and the container
                scrolls horizontally. */}
            <div className="flex flex-1 gap-2 pl-2 sm:gap-3 sm:pl-3">
              {displayColumns.map((column) => (
                <div
                  key={column.dayIso}
                  className="flex-1"
                  style={{ minWidth: minColPx }}
                >
                  <DayColumn
                    column={column}
                    height={height}
                    hourMarks={hourMarks}
                    multiDay={multiDay}
                    extrasPx={extrasPx}
                    compact={compact}
                    weekend={showWeekend && column.isWeekend}
                    allowCreate={!isTouch}
                    payloads={payloads}
                    tasks={tasks}
                    categories={categories}
                    layer={layer}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        // Clip so a committed swipe can slide the day fully off-screen.
        <div className="overflow-hidden">
          <div
            ref={swipeRef}
            className="flex gap-2 sm:gap-3"
            onPointerDown={isTouch ? onPointerDown : undefined}
            onPointerMove={isTouch ? onPointerMove : undefined}
            onPointerUp={isTouch ? onPointerUp : undefined}
            onPointerCancel={isTouch ? onPointerCancel : undefined}
            style={{
              touchAction: isTouch ? "pan-y" : undefined,
              willChange: isTouch ? "transform" : undefined,
            }}
          >
            {/* Shared hour axis. The matching p-1 keeps its labels aligned with
                the day columns, which carry p-1 for the today-highlight halo. */}
            <div
              className="flex shrink-0 flex-col p-1"
              style={{ width: "2.5rem" }}
            >
              <div style={{ height: HEADER_PX + extrasPx }} />
              <div className="relative" style={{ height }}>
                {hourMarks.map((mark) => (
                  <span
                    key={mark.hour}
                    className="absolute right-1 -translate-y-1/2 whitespace-nowrap text-[0.625rem] tabular"
                    style={{ top: `${mark.topPct}%`, color: "var(--text-faint)" }}
                  >
                    {mark.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Day columns. */}
            <div
              className="grid min-w-0 flex-1 gap-2 sm:gap-3"
              style={{
                gridTemplateColumns: `repeat(${displayColumns.length}, minmax(0, 1fr))`,
              }}
            >
              {displayColumns.map((column) => (
                <DayColumn
                  key={column.dayIso}
                  column={column}
                  height={height}
                  hourMarks={hourMarks}
                  multiDay={multiDay}
                  extrasPx={extrasPx}
                  compact={compact}
                  weekend={showWeekend && column.isWeekend}
                  allowCreate={!isTouch}
                  payloads={payloads}
                  tasks={tasks}
                  categories={categories}
                  layer={layer}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function DayColumn({
  column,
  height,
  hourMarks,
  multiDay,
  extrasPx,
  compact,
  weekend,
  allowCreate,
  payloads,
  tasks,
  categories,
  layer,
  overlay = false,
}: {
  column: CalendarColumn;
  height: number;
  hourMarks: DayTimelineModel["hourMarks"];
  multiDay: boolean;
  /** Height reserved above the grid for all-day chips (same for every column). */
  extrasPx: number;
  /** Narrow column — render thin colour-strip blocks with hover details. */
  compact: boolean;
  /** Saturday/Sunday in a week-grain view — dim the column slightly. */
  weekend: boolean;
  /** Drag-to-create on both lanes (mouse/desktop only — touch keeps swipe). */
  allowCreate: boolean;
  payloads: Record<string, TimelineBlockPayload>;
  tasks: LinkableTask[];
  categories: PickableCategory[];
  layer: CalendarLayer;
  /**
   * Phone, one day, both layers: one full-width column instead of two half
   * ones. What happened is drawn solid underneath; the plan sits on top as
   * see-through outlines, so titles get the whole width and a slip shows as
   * the fill sliding out of its outline.
   */
  overlay?: boolean;
}) {
  const { model, isToday } = column;
  const windowStartIso = model.windowStart.toISOString();
  const windowEndIso = model.windowEnd.toISOString();
  const showPlan = layer !== "actual";
  // A day still ahead has no actual layer worth a column in a multi-day view.
  const showActual = layer !== "plan" && !(multiDay && layer === "both" && column.isFuture);
  // One day, two layers: the plan gets the wider column (it carries titles),
  // what really happened sits beside it as solid bars. Multi-day columns are
  // too narrow to favour one side.
  const stacked = overlay && !multiDay && showPlan && showActual;
  const quietIds = stacked ? hiddenActualLabels(model.planned, model.actual, height) : undefined;
  const template =
    showPlan && showActual && !stacked
      ? multiDay
        ? "minmax(0,1fr) minmax(0,1fr)"
        : "minmax(0,1.55fr) minmax(0,1fr)"
      : "minmax(0,1fr)";

  return (
    <div
      className="flex min-w-0 flex-col rounded-lg p-1"
      style={{
        background: weekend
          ? "color-mix(in srgb, var(--bg-page) 93%, #000)"
          : undefined,
      }}
      data-testid="calendar-day-column"
    >
      <div style={{ height: HEADER_PX }} className="flex items-end">
        {multiDay ? (
          <div className="flex w-full items-center justify-center gap-1.5">
            <span
              className="text-[0.625rem] font-semibold uppercase tracking-wider"
              style={{ color: isToday ? "var(--accent-strong)" : "var(--text-faint)" }}
            >
              {column.weekday}
            </span>
            <span
              className="flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[0.8125rem] font-semibold tabular"
              style={{
                background: isToday ? "var(--accent)" : "transparent",
                color: isToday ? "var(--text-on-accent)" : "var(--text)",
              }}
            >
              {column.dayNum}
            </span>
          </div>
        ) : (
          <div
            className="grid w-full items-end gap-1.5"
            style={{ gridTemplateColumns: template }}
          >
            {stacked ? (
              <LaneLabel text="Outline = plan · fill = what happened" />
            ) : (
              <>
                {showPlan ? <LaneLabel text="Plan" /> : null}
                {showActual ? <LaneLabel text="Actual" /> : null}
              </>
            )}
          </div>
        )}
      </div>

      <DayExtras model={model} multiDay={multiDay} heightPx={extrasPx} />

      <div className="relative">
        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: template }}
        >
          {stacked ? (
            <div className="grid" style={{ gridArea: "1 / 1" }}>
              <div style={{ gridArea: "1 / 1" }}>
                <TimelineLane
                  blocks={model.actual}
                  hourMarks={hourMarks}
                  windowStartIso={windowStartIso}
                  windowEndIso={windowEndIso}
                  height={height}
                  variant="actual"
                  payloads={payloads}
                  tasks={tasks}
                  categories={categories}
                  context={model.context}
                  gaps={model.untracked}
                  phone={model.phone}
                  underPlan
                  quietIds={quietIds}
                  tapCreate
                />
              </div>
              <div style={{ gridArea: "1 / 1" }} className="pointer-events-none">
                <TimelineLane
                  blocks={model.planned}
                  hourMarks={[]}
                  windowStartIso={windowStartIso}
                  windowEndIso={windowEndIso}
                  height={height}
                  variant="planned"
                  payloads={payloads}
                  tasks={tasks}
                  categories={categories}
                  habits={model.habits}
                  seeThrough
                />
              </div>
            </div>
          ) : null}
          {showPlan && !stacked ? (
            <TimelineLane
              blocks={model.planned}
              hourMarks={hourMarks}
              windowStartIso={windowStartIso}
              windowEndIso={windowEndIso}
              height={height}
              variant="planned"
              narrow={compact}
              payloads={payloads}
              tasks={tasks}
              categories={categories}
              habits={model.habits}
              enableCreate={allowCreate}
              tapCreate={overlay && !allowCreate}
            />
          ) : null}
          {showActual && !stacked ? (
            <TimelineLane
              blocks={model.actual}
              hourMarks={hourMarks}
              windowStartIso={windowStartIso}
              windowEndIso={windowEndIso}
              height={height}
              variant="actual"
              narrow={compact}
              payloads={payloads}
              tasks={tasks}
              categories={categories}
              context={model.context}
              gaps={model.untracked}
              phone={model.phone}
              enableCreate={allowCreate}
              tapCreate={overlay && !allowCreate}
            />
          ) : null}
        </div>
        {model.wake?.topPct != null ? (
          <div
            className="pointer-events-none absolute inset-x-0 z-[5] flex items-center"
            style={{ top: `${model.wake.topPct}%` }}
            data-testid="calendar-wake-marker"
          >
            <span
              className="-translate-y-1/2 rounded-full px-1.5 py-px text-[0.5625rem] font-semibold tabular"
              style={{
                background: "var(--bg-page)",
                color: "var(--text-muted)",
                boxShadow: "inset 0 0 0 1px var(--border-soft)",
              }}
            >
              {multiDay ? "☀" : `☀ ${model.wake.label}`}
            </span>
            <span
              className="h-px flex-1 -translate-y-1/2"
              style={{ background: "var(--border-soft)" }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function LaneLabel({ text }: { text: string }) {
  return (
    <p
      className="px-0.5 text-[0.625rem] font-semibold uppercase tracking-wider"
      style={{ color: "var(--text-faint)" }}
    >
      {text}
    </p>
  );
}

/**
 * The bits of a day that don't belong on the hour grid: all-day items
 * (birthdays, feed events) and last night's sleep, folded into one line.
 * Multi-day columns show only the all-day chips, one line each.
 */
function DayExtras({
  model,
  multiDay,
  heightPx,
}: {
  model: DayTimelineModel;
  multiDay: boolean;
  heightPx: number;
}) {
  if (heightPx === 0) return null;
  const sleep = multiDay ? null : model.sleep;
  const chipClass =
    "shrink-0 max-w-full truncate rounded-md px-2 text-[0.6875rem] leading-[24px]";
  return (
    <div
      className={`flex gap-1 ${multiDay ? "flex-col" : "no-scrollbar items-start overflow-x-auto"}`}
      style={{ height: heightPx }}
      data-testid="calendar-day-extras"
    >
      {model.allDay.map((item) => (
        <span
          key={item.id}
          className={`${chipClass} font-medium`}
          style={{
            background: `color-mix(in srgb, ${item.color} 14%, var(--bg-page))`,
            color: "var(--text)",
          }}
          title={item.title}
        >
          {item.title}
        </span>
      ))}
      {sleep ? (
        <span
          className={`${chipClass} tabular`}
          style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }}
        >
          ☾ {sleep.label}
        </span>
      ) : null}
    </div>
  );
}
