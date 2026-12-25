"use client";

// One vertical lane of the day timeline (planned OR tracked). Renders the
// hour grid, any read-only rhythm context, the live "now" line, and the
// positioned blocks. The tracked lane additionally supports click-drag to
// carve out a new time entry (snapping to 15-minute steps) which opens the
// shared EntryModal with the dragged range pre-filled.

import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useRef,
  useState,
} from "react";
import type { LinkableTask } from "../../time/entry-editor";
import { EntryModal } from "../../time/entry-editor";
import type {
  HabitGhostBlock as HabitGhost,
  PhoneBurst,
  TimelineBlock,
  TimelineHourMark,
} from "../_lib/timeline";
import {
  CalendarBlockModal,
  TimelineBlockButton,
  type TimelineBlockPayload,
} from "./timeline-block";
import type { PickableCategory } from "./category-picker";
import { HabitGhostBlock } from "./habit-ghost-block";
import { TimelineNowLine } from "./timeline-now-line";
import { categoryColor } from "@/lib/time-categories";

const SNAP_MINUTES = 15;
const DEFAULT_SLOT_MINUTES = 30;
// A tap (not a scroll or a swipe) on the phone: barely moved, quickly lifted.
const TAP_SLOP_PX = 8;
const TAP_MAX_MS = 400;

function snap(minutes: number, totalMinutes: number): number {
  const snapped = Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.min(totalMinutes, Math.max(0, snapped));
}

function dateField(date: Date): string {
  return date.toLocaleDateString("en-CA");
}

function timeField(date: Date): string {
  return date.toLocaleTimeString("en-CA", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function rangeLabel(start: Date, end: Date): string {
  const fmt = (d: Date) =>
    d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${fmt(start)} – ${fmt(end)}`;
}

export function TimelineLane({
  blocks,
  hourMarks,
  windowStartIso,
  windowEndIso,
  height,
  variant,
  narrow = false,
  payloads,
  tasks,
  categories = [],
  context = [],
  habits = [],
  gaps = [],
  phone = [],
  enableCreate = false,
  seeThrough = false,
  underPlan = false,
  quietIds,
  tapCreate = false,
}: {
  blocks: TimelineBlock[];
  hourMarks: TimelineHourMark[];
  windowStartIso: string;
  windowEndIso: string;
  height: number;
  variant: "planned" | "actual";
  /** Narrow column: thin colour-strip blocks with a hover popover. */
  narrow?: boolean;
  payloads: Record<string, TimelineBlockPayload>;
  tasks: LinkableTask[];
  /** TimeCategory options for the planned-lane create/edit sheet. */
  categories?: PickableCategory[];
  /** Read-only rhythm context drawn behind the tracked blocks. */
  context?: TimelineBlock[];
  /** Habit reminder ghosts drawn behind the planned blocks. */
  habits?: HabitGhost[];
  /** Past waking time with nothing tracked, hatched on the tracked lane. */
  gaps?: { topPct: number; heightPct: number; minutes: number; label: string }[];
  /** Phone app bursts, drawn as a strip on the right of the tracked lane. */
  phone?: PhoneBurst[];
  /** Allow dragging out a new block (planned lane) / entry (tracked lane). */
  enableCreate?: boolean;
  /** One-column phone view: the plan drawn as outlines over what happened. */
  seeThrough?: boolean;
  /** One-column phone view: the tracked lane drawn under the plan. */
  underPlan?: boolean;
  /** Tracked blocks whose label the plan above already shows or covers. */
  quietIds?: Set<string>;
  /**
   * Phone: a tap on empty time opens a 30-minute block there. From now on it
   * plans a block; earlier it logs time. Scrolling and swiping stay native.
   */
  tapCreate?: boolean;
}) {
  const laneRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef(0);
  const [drag, setDrag] = useState<{ startMin: number; endMin: number } | null>(
    null,
  );
  const [pending, setPending] = useState<{
    date: string;
    start: string;
    end: string;
    kind: "planned" | "actual";
  } | null>(null);
  const tapRef = useRef<{ x: number; y: number; at: number } | null>(null);

  const windowStartMs = new Date(windowStartIso).getTime();
  const windowEndMs = new Date(windowEndIso).getTime();
  const totalMinutes = Math.max(1, (windowEndMs - windowStartMs) / 60_000);

  const minutesFromEvent = (clientY: number): number => {
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return 0;
    const y = Math.min(rect.height, Math.max(0, clientY - rect.top));
    return snap((y / rect.height) * totalMinutes, totalMinutes);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (tapCreate && !enableCreate) {
      if (event.button !== 0) return;
      tapRef.current = { x: event.clientX, y: event.clientY, at: event.timeStamp };
      return;
    }
    if (!enableCreate) return;
    // Primary button / touch / pen only; let block taps bubble out (they
    // stop propagation themselves).
    if (event.button !== 0) return;
    const min = minutesFromEvent(event.clientY);
    anchorRef.current = min;
    setDrag({ startMin: min, endMin: min });
    laneRef.current?.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const min = minutesFromEvent(event.clientY);
    setDrag({
      startMin: Math.min(anchorRef.current, min),
      endMin: Math.max(anchorRef.current, min),
    });
  };

  // The sheet opens on the click that follows the tap, not on pointerup:
  // opened earlier, that same click lands on the sheet's backdrop and shuts it.
  const handleTapClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const tap = tapRef.current;
    tapRef.current = null;
    if (!tap) return;
    const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y);
    if (moved > TAP_SLOP_PX || event.timeStamp - tap.at > TAP_MAX_MS) return;
    const startMin = Math.min(
      minutesFromEvent(event.clientY),
      Math.max(0, totalMinutes - DEFAULT_SLOT_MINUTES),
    );
    const startDate = new Date(windowStartMs + startMin * 60_000);
    const endDate = new Date(windowStartMs + (startMin + DEFAULT_SLOT_MINUTES) * 60_000);
    setPending({
      date: dateField(startDate),
      start: timeField(startDate),
      end: timeField(endDate),
      // From now on you're planning; before now you're filling in what happened.
      kind: endDate.getTime() > Date.now() ? "planned" : "actual",
    });
  };

  const handlePointerUp = () => {
    if (!drag) return;
    let startMin = drag.startMin;
    let endMin = drag.endMin;
    // A click (or sub-15-min drag) becomes a default 30-minute slot.
    if (endMin - startMin < SNAP_MINUTES) {
      startMin = Math.min(
        anchorRef.current,
        Math.max(0, totalMinutes - DEFAULT_SLOT_MINUTES),
      );
      endMin = Math.min(totalMinutes, startMin + DEFAULT_SLOT_MINUTES);
    }
    const startDate = new Date(windowStartMs + startMin * 60_000);
    const endDate = new Date(windowStartMs + endMin * 60_000);
    setDrag(null);
    setPending({
      date: dateField(startDate),
      start: timeField(startDate),
      end: timeField(endDate),
      kind: variant,
    });
  };

  const previewTop = drag ? (drag.startMin / totalMinutes) * height : 0;
  const previewHeight = drag
    ? ((drag.endMin - drag.startMin) / totalMinutes) * height
    : 0;

  return (
    <>
      <div
        ref={laneRef}
        // flex-col so the empty-state child can grow (flex-1) and centre itself
        // within the lane's fixed height. overflow-hidden clips the absolutely
        // positioned blocks to the rounded bounds. The grid/blocks are absolute,
        // so they're out of flow and unaffected by the flex layout.
        className="relative flex flex-col overflow-hidden rounded"
        style={{
          height,
          background: seeThrough
            ? "transparent"
            : variant === "planned" || underPlan
              ? "var(--bg-tint)"
              : "transparent",
          boxShadow:
            variant === "planned" || underPlan ? undefined : "inset 0 0 0 1px var(--border-faint)",
          pointerEvents: seeThrough ? "none" : undefined,
          touchAction: enableCreate ? "none" : undefined,
          cursor: enableCreate ? "crosshair" : undefined,
          userSelect: enableCreate ? "none" : undefined,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={tapCreate && !enableCreate ? handleTapClick : undefined}
        onPointerCancel={() => {
          tapRef.current = null;
          setDrag(null);
        }}
      >
        {hourMarks.map((mark) => (
          <div
            key={mark.hour}
            className="absolute inset-x-0"
            style={{
              top: `${mark.topPct}%`,
              borderTop: "1px solid var(--border-faint)",
            }}
            aria-hidden
          />
        ))}

        {/* Rhythm context: a near-invisible solid tint + thin left rule, so it
            reads as quiet background and never competes with the tracked blocks
            painted on top. (Previously a diagonal hatch — far too noisy.) */}
        {context.map((block) => (
          <div
            key={block.id}
            className="absolute left-0 right-0 flex items-start justify-end overflow-hidden rounded-sm px-1.5 py-0.5"
            style={{
              top: `${block.topPct}%`,
              height: `${block.heightPct}%`,
              background: `color-mix(in srgb, ${block.color} 6%, transparent)`,
              borderLeft: `2px solid color-mix(in srgb, ${block.color} 30%, transparent)`,
              pointerEvents: "none",
            }}
            aria-hidden
          >
            <span
              className="max-w-full truncate rounded-sm px-1 py-0.5 text-[0.5625rem] font-semibold uppercase leading-none tracking-wider"
              style={{
                color: block.color,
                // Translucent page-coloured backing: lifts the saturated label
                // off the same-hue striped fill so it stays legible, while the
                // parent's overflow-hidden keeps it clipped to the block.
                background: "color-mix(in srgb, var(--bg-page) 78%, transparent)",
              }}
            >
              {block.title}
            </span>
          </div>
        ))}

        {/* Not tracked: past waking time with no entry, hatched so a blank
            stretch reads as "unknown" rather than "nothing happened". Sits
            under the blocks; drag-to-create on top of it logs that time. */}
        {gaps.map((gap) => {
          const gapPx = (gap.heightPct / 100) * height;
          return (
            <div
              key={`${gap.topPct}-${gap.minutes}`}
              // Under the plan (phone), plan titles sit top-left, so the label
              // moves to the bottom-right and only shows on longer gaps.
              className={`absolute inset-x-1 flex overflow-hidden rounded ${
                underPlan ? "items-end justify-end p-1" : "items-center justify-center"
              }`}
              style={{
                top: `${gap.topPct}%`,
                height: `${gap.heightPct}%`,
                backgroundImage:
                  "repeating-linear-gradient(135deg, var(--border-soft) 0 1px, transparent 1px 7px)",
                boxShadow: "inset 0 0 0 1px var(--border-faint)",
                pointerEvents: "none",
              }}
              title={`Not tracked · ${gap.label}`}
              data-testid="calendar-not-tracked"
            >
              {gapPx >= (underPlan ? 48 : 20) && !narrow ? (
                <span
                  className="truncate rounded-sm px-1 text-[0.5625rem] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)", background: "var(--bg-tint)" }}
                >
                  Not tracked
                </span>
              ) : null}
            </div>
          );
        })}

        {/* Habit ghosts: dashed reminder templates on the planned lane. They're
            rendered before the real blocks so a real entry visually wins where
            they overlap, but each ghost carries its own z-index (see
            HabitGhostBlock) so it still receives taps and can open its action
            popover even when a planned block shares the slot. */}
        {habits.map((ghost) => (
          <div key={ghost.id} style={{ pointerEvents: "auto" }}>
            <HabitGhostBlock block={ghost} narrow={narrow} />
          </div>
        ))}

        {seeThrough ? null : (
          <TimelineNowLine
            windowStartIso={windowStartIso}
            windowEndIso={windowEndIso}
          />
        )}

        {/* Drag-to-create preview. */}
        {drag ? (
          <div
            className="pointer-events-none absolute inset-x-0.5 z-20 flex items-start justify-center rounded-sm"
            style={{
              top: previewTop,
              height: Math.max(previewHeight, 2),
              background: "color-mix(in srgb, var(--accent) 24%, transparent)",
              border: "1px solid var(--accent)",
            }}
            aria-hidden
          >
            {previewHeight > 16 ? (
              <span
                className="mt-0.5 text-[0.5625rem] font-semibold tabular"
                style={{ color: "var(--accent-strong)" }}
              >
                {rangeLabel(
                  new Date(windowStartMs + drag.startMin * 60_000),
                  new Date(windowStartMs + drag.endMin * 60_000),
                )}
              </span>
            ) : null}
          </div>
        ) : null}

        {blocks.map((block) => {
          const blockPx = (block.heightPct / 100) * height;
          const payload = payloads[block.id];
          if (!payload) return null;
          return (
            <TimelineBlockButton
              key={block.id}
              block={block}
              variant={variant}
              heightPx={blockPx}
              narrow={narrow}
              payload={payload}
              tasks={tasks}
              categories={categories}
              minutesPerPx={variant === "planned" && height > 0 ? totalMinutes / height : 0}
              seeThrough={seeThrough}
              underPlan={underPlan}
              quiet={quietIds?.has(block.id) ?? false}
            />
          );
        })}

        {/* Phone bursts: a strip down the right edge, over the blocks, so
            Instagram during "Deep work" shows inside the block it ate. */}
        {phone.map((burst) => (
          <PhoneBurstStrip
            key={burst.id}
            burst={burst}
            heightPx={(burst.heightPct / 100) * height}
            narrow={narrow}
          />
        ))}

        {blocks.length === 0 && habits.length === 0 && gaps.length === 0 && phone.length === 0 && !drag && !narrow && !seeThrough && !underPlan ? (
          // Grow to fill the lane and centre the hint statically within it.
          // flex-1 makes this the only flow child that expands to the lane's
          // full height; items/justify-center park the text in the middle. It
          // scrolls naturally with the page rather than tracking the viewport.
          // pointer-events stay off so taps fall through to the lane
          // (drag-to-create) beneath.
          <div className="pointer-events-none flex flex-1 items-center justify-center px-2">
            <p
              className="text-center text-[0.6875rem]"
              style={{ color: "var(--text-faint)" }}
            >
              {variant === "planned"
                ? enableCreate
                  ? "Drag to add a block"
                  : "Nothing planned"
                : enableCreate
                  ? "Drag to log time"
                  : "Nothing tracked yet"}
            </p>
          </div>
        ) : null}
      </div>

      {pending ? (
        pending.kind === "planned" ? (
          <CalendarBlockModal
            mode="create"
            defaults={pending}
            categories={categories}
            tasks={tasks}
            onClose={() => setPending(null)}
          />
        ) : (
          <EntryModal
            title="Log time"
            entry={null}
            defaults={pending}
            tasks={tasks}
            onClose={() => setPending(null)}
          />
        )
      ) : null}
    </>
  );
}

const PHONE_COLOR = categoryColor("phone");

function PhoneBurstStrip({
  burst,
  heightPx,
  narrow,
}: {
  burst: PhoneBurst;
  heightPx: number;
  narrow: boolean;
}) {
  const title = [
    `Phone · ${burst.apps}`,
    burst.label,
    burst.during ? `during ${burst.during}` : null,
    burst.guessed ? "end time guessed (no close signal)" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const showLabel = !narrow && burst.minutes >= 5;
  return (
    <div
      className="absolute right-0.5 z-10 flex items-start justify-end gap-1"
      style={{
        top: `${burst.topPct}%`,
        height: Math.max(heightPx, 3),
        pointerEvents: "auto",
      }}
      title={title}
      aria-label={title}
      role="img"
      onPointerDown={(event) => event.stopPropagation()}
      data-testid="calendar-phone-burst"
    >
      {showLabel ? (
        <span
          className="mt-px whitespace-nowrap rounded-sm px-1 text-[0.5625rem] font-semibold leading-[13px] tabular"
          style={{
            color: PHONE_COLOR,
            background: "color-mix(in srgb, var(--bg-page) 88%, transparent)",
            boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${PHONE_COLOR} 35%, transparent)`,
          }}
        >
          📱 {burst.minutes}m
        </span>
      ) : null}
      <span
        className="h-full rounded-full"
        style={{
          width: narrow ? 3 : 5,
          background: burst.guessed
            ? `repeating-linear-gradient(180deg, ${PHONE_COLOR} 0 4px, transparent 4px 7px)`
            : PHONE_COLOR,
        }}
      />
    </div>
  );
}
