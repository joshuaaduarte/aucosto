"use client";

// Segmented 1D · 2D · 3D · 5D · W · Month control for the calendar timeline.
//
// The chosen view drives both the URL (so the server can fetch the right span
// of days) and localStorage (so it sticks between visits). The URL is the
// source of truth while a view param is present; on a bare visit we reconcile
// to the saved preference on mount.

import { useEffect, useRef } from "react";
import Link from "@/components/app-link";
import { useRouter } from "next/navigation";
import {
  segmentedItemClass,
  segmentedItemStyle,
  segmentedTrackClass,
  segmentedTrackStyle,
} from "@/components/ui";
import {
  CALENDAR_VIEWS,
  isCalendarView,
  type CalendarView,
} from "../_lib/views";

// Re-exported for existing client-side importers (e.g. day-timeline). Server
// code must import these from ../_lib/views directly — a function exported from
// this "use client" module cannot be called server-side.
export { CALENDAR_VIEWS, isCalendarView, type CalendarView };

const STORAGE_KEY = "aucosto:calendar-view";
const LABELS: Record<CalendarView, string> = {
  "1d": "1D",
  "2d": "2D",
  "3d": "3D",
  "5d": "5D",
  w: "W",
};

function hrefFor(view: CalendarView, anchorDay: string) {
  return `/app/calendar?view=${view}&day=${anchorDay}`;
}

export function ViewSelector({
  view,
  anchorDay,
  hasExplicitView,
}: {
  view: CalendarView;
  /** YYYY-MM-DD anchor to preserve when switching views. */
  anchorDay: string;
  /** Whether the URL already carried an explicit ?view (skips the sync). */
  hasExplicitView: boolean;
}) {
  const router = useRouter();
  const syncedRef = useRef(false);

  // On a bare visit (no ?view), jump to the saved preference once.
  useEffect(() => {
    if (syncedRef.current) return;
    syncedRef.current = true;
    if (hasExplicitView) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      saved = null;
    }
    if (isCalendarView(saved ?? undefined) && saved !== view) {
      router.replace(hrefFor(saved as CalendarView, anchorDay), {
        scroll: false,
      });
    }
  }, [hasExplicitView, view, anchorDay, router]);

  const choose = (next: CalendarView) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode / disabled storage — URL still carries the view.
    }
    if (next !== view) router.push(hrefFor(next, anchorDay), { scroll: false });
  };

  // The shared Segmented look (buttons for the views, which also save the
  // choice; Month is a plain link to its own page).
  return (
    <div
      className={segmentedTrackClass}
      role="group"
      aria-label="Calendar view"
      style={segmentedTrackStyle}
    >
      {CALENDAR_VIEWS.map((option) => {
        const active = option === view;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => choose(option)}
            className={`${segmentedItemClass} min-w-[2.25rem] px-2.5 tabular`}
            style={segmentedItemStyle(active)}
          >
            {LABELS[option]}
          </button>
        );
      })}
      <Link
        href="/app/calendar/month"
        className={`${segmentedItemClass} px-2.5`}
        style={segmentedItemStyle(false)}
      >
        Month
      </Link>
    </div>
  );
}
