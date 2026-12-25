"use client";

// Interactive timeline block. Tapping a tracked entry opens the shared
// entry edit modal; tapping a planned block opens a compact edit sheet
// (title/time, mark done, delete); tapping the running block jumps to the
// time page where the live session controls are.

import {
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  EntryModal,
  type EditableEntry,
  type LinkableTask,
} from "../../time/entry-editor";
import { fillIsoWindowFields, wallClockWindow } from "@/lib/wall-clock";
import { dragLabel, type DragWindow } from "@/lib/block-drag";
import { BLOCK_MOVED_EVENT, useBlockDrag, type BlockMovedDetail } from "./use-block-drag";
import { useBodyScrollLock } from "../../_components/use-body-scroll-lock";
import {
  completeCalendarItemAction,
  createCalendarBlockAction,
  dragCalendarItemAction,
  deleteCalendarItemAction,
  updateCalendarBlockAction,
} from "../actions";
import { NOT_SAVED, showToast } from "../../_components/app-toast";
import { announcePlanned } from "./block-toasts";
import { CategoryPicker, type PickableCategory } from "./category-picker";
import type { TimelineBlock } from "../_lib/timeline";
import { SectionLabel } from "@/components/ui";
import { recurrenceLabel, type RecurrenceRule } from "@/lib/recurrence";

export type TimelineItemPayload = {
  id: string;
  title: string;
  dateValue: string;
  startValue: string;
  endValue: string;
  status: string;
  /** Assigned TimeCategory id (raw-SQL column), or null. */
  categoryId: string | null;
  recurrenceRule?: RecurrenceRule | null;
  recurrenceParentId?: string | null;
  /** Name of the linked calendar this event is mirrored from (read-only). */
  linkedCalendar?: string | null;
};

export type TimelineBlockPayload =
  | { type: "entry"; entry: EditableEntry }
  | { type: "running" }
  | { type: "item"; item: TimelineItemPayload };

function repeatValue(rule: RecurrenceRule | null | undefined) {
  if (!rule) return "none";
  if (rule.frequency === "daily") return "daily";
  if (rule.frequency === "monthly") return "monthly";
  if (rule.weekdays?.join(",") === "1,2,3,4,5") return "weekdays";
  if (rule.weekdays?.length) return "custom";
  return "weekly";
}

export function TimelineBlockButton({
  block,
  variant,
  heightPx,
  narrow,
  payload,
  tasks,
  categories = [],
  minutesPerPx = 0,
  seeThrough = false,
  underPlan = false,
  quiet = false,
}: {
  block: TimelineBlock;
  variant: "planned" | "actual";
  /** Rendered pixel height — drives how much detail the block can show. */
  heightPx: number;
  /** Narrow column: thin colour strip + single line, full detail on hover. */
  narrow: boolean;
  payload: TimelineBlockPayload;
  tasks: LinkableTask[];
  /** TimeCategory options for the planned-block edit sheet's picker. */
  categories?: PickableCategory[];
  /** Lane minutes per pixel; set to let a planned block be dragged. */
  minutesPerPx?: number;
  /** Plan outline over what happened (one-column phone view). */
  seeThrough?: boolean;
  /** Tracked block drawn under the plan: label at the bottom right. */
  underPlan?: boolean;
  /** Colour only: the plan drawn over it carries the name. */
  quiet?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // Drag to move / stretch: your own planned blocks only (linked calendars
  // are read-only, tracked time is edited in its sheet).
  const item = payload.type === "item" ? payload.item : null;
  const draggable =
    variant === "planned" && minutesPerPx > 0 && item !== null && !item.linkedCalendar;
  const original: DragWindow | null = item
    ? wallClockWindow(item.dateValue, item.startValue, item.endValue)
    : null;
  const { elementRef, preview, clearPreview, consumeClick, handlers } = useBlockDrag({
    enabled: draggable,
    original,
    minutesPerPx,
    onDrop: async (next, before) => {
      if (!item) return false;
      const result = await dragCalendarItemAction({
        id: item.id,
        startIso: next.startsAt.toISOString(),
        endIso: next.endsAt.toISOString(),
      });
      const detail: BlockMovedDetail = result.ok
        ? {
            id: result.id,
            title: item.title,
            before: { startIso: before.startsAt.toISOString(), endIso: before.endsAt.toISOString() },
            label: dragLabel(next),
          }
        : { error: result.error };
      window.dispatchEvent(new CustomEvent(BLOCK_MOVED_EVENT, { detail }));
      if (result.ok) router.refresh();
      return result.ok;
    },
  });
  // The page came back with the block in its new spot: drop the preview.
  useEffect(() => {
    clearPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.topPct, block.heightPct]);
  const shiftPx =
    preview && original && minutesPerPx > 0
      ? (preview.window.startsAt.getTime() - original.startsAt.getTime()) / 60_000 / minutesPerPx
      : 0;
  const growPx =
    preview && original && minutesPerPx > 0
      ? ((preview.window.endsAt.getTime() - preview.window.startsAt.getTime()) -
          (original.endsAt.getTime() - original.startsAt.getTime())) /
        60_000 /
        minutesPerPx
      : 0;
  // Hover popover (narrow columns only). Captured in viewport coords and
  // portalled to <body> so the lane's overflow-clip can't trap it.
  const [pop, setPop] = useState<{
    left: number;
    top: number;
    flip: boolean;
  } | null>(null);

  // Detail tiers for full (1D) blocks: tiny (label only) under ~30px, time on a
  // second line under ~62px, category chip once there's real room.
  const showTime = !narrow && !quiet && heightPx >= 30;
  const showCategory = !narrow && !underPlan && heightPx >= 62;
  // Below ~18px the 11px title line can't render without being clipped to an
  // unreadable sliver, so hide it entirely and leave just the colour strip
  // (hover/tap still surfaces the detail). Narrow columns are a designed
  // single-line strip affordance, so they always keep their label.
  const showTitle = narrow || (!quiet && heightPx >= 18);
  // No taller minimum on touch: the layout already draws every block at least
  // 22 minutes tall and packs neighbours by that height, so a bigger CSS
  // minimum would spill one short block over the next. The phone pager gets
  // more pixels per hour instead (day-timeline.tsx).

  const category = payload.type === "entry" ? payload.entry.category : null;
  const notes = payload.type === "entry" ? payload.entry.notes : null;

  const onEnter = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (!narrow) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const CARD_W = 240;
    let left = rect.left;
    if (left + CARD_W > window.innerWidth - 8) {
      left = window.innerWidth - 8 - CARD_W;
    }
    left = Math.max(8, left);
    // Flip above the block when there isn't comfortable room below.
    const flip = rect.bottom + 160 > window.innerHeight;
    setPop({ left, top: flip ? rect.top : rect.bottom, flip });
  };

  return (
    <>
      <button
        type="button"
        ref={elementRef}
        // Keep block taps from starting a drag-create on the lane underneath.
        onPointerDown={(event) => {
          event.stopPropagation();
          handlers.onPointerDown(event);
        }}
        onPointerMove={handlers.onPointerMove}
        onPointerUp={handlers.onPointerUp}
        onPointerCancel={handlers.onPointerCancel}
        onContextMenu={draggable ? (event) => event.preventDefault() : undefined}
        onMouseEnter={onEnter}
        onMouseLeave={() => setPop(null)}
        onClick={(event) => {
          event.stopPropagation();
          setPop(null);
          if (consumeClick()) return;
          if (payload.type === "running") {
            router.push("/app/time");
            return;
          }
          setOpen(true);
        }}
        className={`absolute flex flex-col ${underPlan ? "items-end justify-end text-right" : "justify-start text-left"} overflow-hidden rounded min-h-[15px] ${
          narrow ? "px-1 py-0.5" : "px-1.5 py-0.5"
        }`}
        data-draggable={draggable ? "true" : undefined}
        style={{
          top: `${block.topPct}%`,
          height: growPx ? `calc(${block.heightPct}% + ${growPx}px)` : `${block.heightPct}%`,
          transform: shiftPx ? `translateY(${shiftPx}px)` : undefined,
          zIndex: preview ? 30 : undefined,
          boxShadow: preview ? "0 6px 18px rgba(0,0,0,0.18)" : undefined,
          cursor: draggable ? (preview ? "grabbing" : "grab") : undefined,
          WebkitTouchCallout: draggable ? "none" : undefined,
          userSelect: draggable ? "none" : undefined,
          left: `calc(${block.leftPct}% + 4px)`,
          width: `calc(${block.widthPct}% - 8px)`,
          // The plan is an outline (what you meant to do); tracked time is a
          // solid fill (what happened). A plan block that got done fills in
          // lightly and carries a check, so the two layers read as one day.
          pointerEvents: seeThrough ? "auto" : undefined,
          background:
            variant === "planned" && seeThrough
              ? preview
                ? "var(--bg-page)"
                : "transparent"
              : variant === "planned"
              ? block.muted
                ? `color-mix(in srgb, ${block.color} 10%, var(--bg-page))`
                : "var(--bg-page)"
              : `color-mix(in srgb, ${block.color} ${narrow ? 26 : 30}%, var(--bg-page))`,
          border:
            variant === "planned"
              ? `1px ${block.muted ? "solid" : "dashed"} color-mix(in srgb, ${block.color} 55%, transparent)`
              : undefined,
          borderLeftWidth: narrow ? "4px" : "3px",
          borderLeftStyle: "solid",
          borderLeftColor: block.color,
          opacity: variant === "planned" && block.muted ? 0.8 : 1,
        }}
        aria-label={quiet ? `${block.title} · ${block.detail}` : undefined}
        title={`${block.title} · ${block.detail}${block.note ? ` · ${block.note}` : ""}`}
      >
        {(
          <p
            className={`truncate text-[0.6875rem] font-medium leading-tight ${showTitle ? "" : "hidden"}`}
            style={{ color: "var(--text)" }}
          >
            {block.running ? (
              <span
                className="ink-pulse mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
                style={{ background: "var(--accent)" }}
                aria-hidden
              />
            ) : variant === "planned" && block.muted ? (
              <span className="mr-1" style={{ color: block.color }} aria-label="Done">
                ✓
              </span>
            ) : null}
            {block.title}
          </p>
        )}
        {showTime ? (
          <p
            className="truncate text-[0.625rem] leading-tight"
            style={{ color: "var(--text-faint)" }}
          >
            {preview ? dragLabel(preview.window) : block.detail}
          </p>
        ) : null}
        {draggable ? (
          // Grab the bottom edge to change the length.
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize [@media(pointer:coarse)]:h-3.5"
          />
        ) : null}
        {showCategory && category ? (
          <span
            className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-sm px-1 py-0.5 text-[0.5625rem] font-semibold uppercase tracking-wide"
            style={{
              background: `color-mix(in srgb, ${block.color} 16%, transparent)`,
              color: "var(--text-muted)",
            }}
          >
            {category}
          </span>
        ) : null}
      </button>

      {pop && typeof document !== "undefined"
        ? createPortal(
            <div
              className="pointer-events-none fixed z-50 rounded-md border p-2.5 shadow-lg"
              style={{
                left: pop.left,
                top: pop.top,
                width: 240,
                transform: pop.flip
                  ? "translateY(calc(-100% - 6px))"
                  : "translateY(6px)",
                background: "var(--bg-page)",
                borderColor: "var(--border-soft)",
              }}
              role="tooltip"
            >
              <p
                className="text-[0.8125rem] font-semibold leading-snug"
                style={{ color: "var(--text)" }}
              >
                {block.title}
              </p>
              <p
                className="mt-0.5 text-[0.6875rem] tabular"
                style={{ color: "var(--text-muted)" }}
              >
                {block.detail}
              </p>
              {block.note ? (
                <p className="mt-0.5 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                  {block.note}
                </p>
              ) : null}
              <p
                className="mt-1 flex items-center gap-1.5 text-[0.6875rem]"
                style={{ color: "var(--text-faint)" }}
              >
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ background: block.color }}
                  aria-hidden
                />
                {category ?? (variant === "planned" ? "Planned" : "Tracked")}
              </p>
              {notes ? (
                <p
                  className="mt-1.5 line-clamp-3 text-[0.6875rem] leading-snug"
                  style={{ color: "var(--text-muted)" }}
                >
                  {notes}
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}

      {open && payload.type === "entry" ? (
        <EntryModal
          title={`Edit ${payload.entry.label}`}
          entry={payload.entry}
          tasks={tasks}
          onClose={() => setOpen(false)}
        />
      ) : null}

      {open && payload.type === "item" && payload.item.linkedCalendar ? (
        <LinkedEventModal item={payload.item} onClose={() => setOpen(false)} />
      ) : null}

      {open && payload.type === "item" && !payload.item.linkedCalendar ? (
        <CalendarBlockModal
          mode="edit"
          item={payload.item}
          categories={categories}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/**
 * Read-only sheet for an event mirrored from a linked calendar (Google,
 * Outlook). Edits would be undone by the next sync, so it only explains
 * where the event lives.
 */
function LinkedEventModal({
  item,
  onClose,
}: {
  item: TimelineItemPayload;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const headingId = `linked-event-${item.id}`;
  return createPortal(
    <div className="calendar-modal-backdrop" role="presentation" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="calendar-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <SectionLabel>{item.linkedCalendar}</SectionLabel>
            <h2
              id={headingId}
              className="mt-1 text-[1.125rem] font-semibold tracking-tight"
              style={{ color: "var(--text)" }}
            >
              {item.title}
            </h2>
            <p className="mt-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {item.startValue}–{item.endValue}
            </p>
          </div>
          <button
            type="button"
            className="btn-icon h-8 w-8 rounded-full border"
            style={{ borderColor: "var(--border-faint)" }}
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <p className="mt-4 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          This event comes from your linked {item.linkedCalendar} calendar. Change it there and it
          updates here.
        </p>
      </div>
    </div>,
    document.body,
  );
}

/** Prefill for a new block dragged out on the timeline grid. */
export type BlockDefaults = { date: string; start: string; end: string };

/**
 * Shared create/edit sheet for a planned calendar block. Editing surfaces the
 * Delete / Done controls and submits `updateCalendarBlockAction`; creating (the
 * drag-to-create flow) prefills the dragged window and submits
 * `createCalendarBlockAction`. Both expose the same category picker.
 */
// How many open tasks "Plan a block" offers as one-tap titles.
const TASK_CHOICES = 5;

export function CalendarBlockModal({
  mode,
  item,
  defaults,
  categories = [],
  tasks = [],
  onClose,
}: {
  mode: "create" | "edit";
  /** Required for edit mode. */
  item?: TimelineItemPayload;
  /** Required for create mode — the dragged-out window. */
  defaults?: BlockDefaults;
  categories?: PickableCategory[];
  /** Create mode: open tasks offered as one-tap titles (linked to the task). */
  tasks?: LinkableTask[];
  onClose: () => void;
}) {
  useBodyScrollLock();
  const [taskId, setTaskId] = useState("");
  const taskChoices =
    mode === "create" ? tasks.filter((task) => !task.scheduled).slice(0, TASK_CHOICES) : [];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [seriesArmed, setSeriesArmed] = useState(false);
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? "");
  const [repeat, setRepeat] = useState(() => repeatValue(item?.recurrenceRule ?? null));
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!deleteArmed) return;
    const timer = window.setTimeout(() => setDeleteArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [deleteArmed]);

  useEffect(() => {
    if (!seriesArmed) return;
    const timer = window.setTimeout(() => setSeriesArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [seriesArmed]);

  // Dragging out a window prefills the times — drop the cursor on the title so
  // the block can be named and saved without reaching for the mouse.
  useEffect(() => {
    if (mode === "create") titleRef.current?.focus();
  }, [mode]);

  const run = (action: (formData: FormData) => Promise<unknown>, said: string) => {
    if (!item) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", item.id);
      try {
        await action(formData);
      } catch {
        showToast({ message: NOT_SAVED });
        return;
      }
      showToast({ message: said });
      router.refresh();
      onClose();
    });
  };

  const fieldKey = item?.id ?? "new";
  const headingId = `timeline-item-title-${fieldKey}`;
  const isRecurring = Boolean(item?.recurrenceRule || item?.recurrenceParentId);

  return createPortal(
    <div className="calendar-modal-backdrop" role="presentation" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="calendar-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <SectionLabel>{mode === "create" ? "New block" : "Planned block"}</SectionLabel>
            <h2
              id={headingId}
              className="mt-1 text-[1.125rem] font-semibold tracking-tight"
              style={{ color: "var(--text)" }}
            >
              {mode === "create" ? "Plan a block" : item?.title}
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon h-8 w-8 rounded-full border"
            style={{ borderColor: "var(--border-faint)" }}
            onClick={onClose}
            aria-label="Close block editor"
          >
            ×
          </button>
        </div>

        <form
          action={async (formData) => {
            try {
              if (mode === "create") {
                announcePlanned(await createCalendarBlockAction(formData), Boolean(taskId));
              } else {
                await updateCalendarBlockAction(formData);
                showToast({ message: `Saved ${String(formData.get("title") ?? "")}` });
              }
            } catch {
              // Stay open so nothing typed is lost.
              showToast({ message: NOT_SAVED });
              return;
            }
            router.refresh();
            onClose();
          }}
          className="mt-5 space-y-4"
          onSubmit={(event) => {
            fillIsoWindowFields(event.currentTarget);
          }}
        >
          {item ? <input type="hidden" name="id" value={item.id} /> : null}
          {taskId ? <input type="hidden" name="doItemId" value={taskId} /> : null}
          <input type="hidden" name="categoryId" value={categoryId} />
          <input type="hidden" name="startsAtIso" defaultValue="" />
          <input type="hidden" name="endsAtIso" defaultValue="" />

          <div className="space-y-1.5">
            <label
              className="block text-[0.75rem] font-medium"
              style={{ color: "var(--text-muted)" }}
              htmlFor={`timeline-item-name-${fieldKey}`}
            >
              Title
            </label>
            <input
              ref={titleRef}
              id={`timeline-item-name-${fieldKey}`}
              name="title"
              required
              placeholder={mode === "create" ? "Deep work, workout, errands..." : undefined}
              defaultValue={item?.title ?? ""}
              className="field"
              onChange={() => setTaskId("")}
            />
            {taskChoices.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1" data-testid="plan-block-tasks">
                {taskChoices.map((task) => {
                  const picked = taskId === task.id;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      className="max-w-full truncate rounded-full px-2.5 py-1 text-[0.75rem]"
                      style={{
                        background: picked ? "var(--text)" : "var(--bg-tint)",
                        color: picked ? "var(--bg-page)" : "var(--text-muted)",
                      }}
                      aria-pressed={picked}
                      onClick={() => {
                        const input = titleRef.current;
                        if (picked) {
                          setTaskId("");
                          if (input) input.value = "";
                          return;
                        }
                        if (input) input.value = task.title;
                        setTaskId(task.id);
                      }}
                    >
                      {task.title}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <CategoryPicker
            categories={categories}
            value={categoryId}
            onChange={setCategoryId}
          />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <label
                className="block text-[0.75rem] font-medium"
                style={{ color: "var(--text-muted)" }}
                htmlFor={`timeline-item-date-${fieldKey}`}
              >
                Date
              </label>
              <input
                id={`timeline-item-date-${fieldKey}`}
                name="date"
                type="date"
                required
                defaultValue={item?.dateValue ?? defaults?.date}
                className="field"
              />
            </div>
            <div className="space-y-1.5">
              <label
                className="block text-[0.75rem] font-medium"
                style={{ color: "var(--text-muted)" }}
                htmlFor={`timeline-item-start-${fieldKey}`}
              >
                Start
              </label>
              <input
                id={`timeline-item-start-${fieldKey}`}
                name="start"
                type="time"
                required
                defaultValue={item?.startValue ?? defaults?.start}
                className="field"
              />
            </div>
            <div className="space-y-1.5">
              <label
                className="block text-[0.75rem] font-medium"
                style={{ color: "var(--text-muted)" }}
                htmlFor={`timeline-item-end-${fieldKey}`}
              >
                End
              </label>
              <input
                id={`timeline-item-end-${fieldKey}`}
                name="end"
                type="time"
                required
                defaultValue={item?.endValue ?? defaults?.end}
                className="field"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                className="block text-[0.75rem] font-medium"
                style={{ color: "var(--text-muted)" }}
                htmlFor={`timeline-item-repeat-${fieldKey}`}
              >
                Repeat
              </label>
              <select
                id={`timeline-item-repeat-${fieldKey}`}
                name="repeat"
                className="field"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
                disabled={Boolean(item?.recurrenceParentId)}
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="weekdays">Weekdays</option>
                <option value="custom">Custom weekdays</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label
                className="block text-[0.75rem] font-medium"
                style={{ color: "var(--text-muted)" }}
                htmlFor={`timeline-item-repeat-until-${fieldKey}`}
              >
                Repeat until
              </label>
              <input
                id={`timeline-item-repeat-until-${fieldKey}`}
                name="repeatUntil"
                type="date"
                className="field"
                disabled={repeat === "none" || Boolean(item?.recurrenceParentId)}
              />
            </div>
          </div>

          {repeat === "custom" && !item?.recurrenceParentId ? (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day} className="pill cursor-pointer">
                  <input
                    type="checkbox"
                    name="repeatWeekdays"
                    value={day}
                    className="mr-1"
                    defaultChecked={
                      item?.recurrenceRule?.weekdays?.includes(day) ??
                      (day >= 1 && day <= 5)
                    }
                  />
                  {["S", "M", "T", "W", "T", "F", "S"][day]}
                </label>
              ))}
            </div>
          ) : null}

          {isRecurring ? (
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              {item?.recurrenceParentId
                ? "This is one occurrence in a recurring series."
                : recurrenceLabel(item?.recurrenceRule)}
            </p>
          ) : null}

          <div
            className="sticky bottom-0 -mx-4 mt-2 flex flex-wrap items-center justify-between gap-2 border-t px-4 pb-1 pt-3 sm:-mx-5 sm:px-5"
            style={{
              background: "var(--bg-page)",
              borderColor: "var(--border-faint)",
            }}
          >
            <div className="flex gap-2">
              {mode === "edit" && item ? (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (!deleteArmed) {
                        setDeleteArmed(true);
                        return;
                      }
                      run(deleteCalendarItemAction, `Deleted ${item.title}`);
                    }}
                    className="btn-ghost"
                    style={
                      deleteArmed
                        ? {
                            color: "var(--accent-strong)",
                            background: "var(--accent-tint)",
                          }
                        : undefined
                    }
                  >
                    {deleteArmed ? "Sure?" : "Delete"}
                  </button>
                  {isRecurring ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        // Every repeat goes, and there's no way back.
                        if (!seriesArmed) {
                          setSeriesArmed(true);
                          return;
                        }
                        const formData = new FormData();
                        formData.set("id", item.id);
                        formData.set("scope", "series");
                        startTransition(async () => {
                          await deleteCalendarItemAction(formData);
                          router.refresh();
                          onClose();
                        });
                      }}
                      className="btn-ghost"
                      style={
                        seriesArmed
                          ? { color: "var(--accent-strong)", background: "var(--accent-tint)" }
                          : undefined
                      }
                    >
                      {seriesArmed ? "Sure? Every repeat" : "Delete series"}
                    </button>
                  ) : null}
                  {item.status !== "done" ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(completeCalendarItemAction, `Done: ${item.title}`)}
                      className="btn-ghost"
                    >
                      Done
                    </button>
                  ) : null}
                </>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onClose}
                  className="btn-ghost"
                >
                  Cancel
                </button>
              )}
            </div>
            <button type="submit" disabled={pending} className="btn-ink">
              {pending ? "Saving..." : mode === "create" ? "Add block" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
