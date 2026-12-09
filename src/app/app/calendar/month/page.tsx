// Month view (grid on wider screens) and agenda (the next 30 days, as a list
// on phones). Read-only: tap a day to open it on the timeline, where blocks
// are edited. Linked calendars (iCal links and the iPhone's own) show too.

import Link from "next/link";
import { listCalendarItems } from "@/lib/services/calendar";
import { calendarFeedNames, FEED_SOURCE_TOOL } from "@/lib/services/calendar-feeds";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { PhoneCalendarsOffer } from "../_components/phone-calendars-offer";
import { calendarItemColor, formatShortTime } from "../_lib/derive";
import {
  buildAgenda,
  buildMonthGrid,
  monthGridRange,
  monthParam,
  parseMonthParam,
  shiftMonth,
  type MonthItem,
} from "../_lib/month";

export const dynamic = "force-dynamic";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function timeLabel(item: MonthItem) {
  return item.allDay ? "All day" : `${formatShortTime(item.startsAt)}–${formatShortTime(item.endsAt)}`;
}

export default async function CalendarMonthPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const userId = await resolveActiveUserId();
  const params = await searchParams;
  const now = new Date();
  const monthStart = parseMonthParam(params.m, now);
  const grid = monthGridRange(monthStart);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const agendaEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
  const from = grid.from < today ? grid.from : today;
  const to = grid.to > agendaEnd ? grid.to : agendaEnd;

  const [occurrences, feedNames] = await Promise.all([
    listCalendarItems(userId, { from, to }),
    calendarFeedNames(userId),
  ]);
  const items: MonthItem[] = occurrences.map((item) => ({
    id: item.id,
    title: item.title,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    allDay: item.allDay,
    color: calendarItemColor(item),
    linked: item.sourceTool === FEED_SOURCE_TOOL ? (feedNames.get(item.sourceRefId ?? "") ?? "Linked") : null,
  }));
  const weeks = buildMonthGrid(monthStart, items, now);
  const agenda = buildAgenda(items, now);
  const title = monthStart.toLocaleDateString([], { month: "long", year: "numeric" });

  return (
    <div className="space-y-6" style={{ paddingBottom: "calc(var(--bottom-inset) + 2rem)" }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
            Calendar
          </p>
          <h1 className="text-[1.5rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
            <span className="hidden sm:inline">{title}</span>
            <span className="sm:hidden">Coming up</span>
          </h1>
        </div>
        <nav className="flex items-center gap-2 text-[0.8125rem]">
          <Link href="/app/calendar" className="btn-ghost">
            Day view
          </Link>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <Link href={`/app/calendar/month?m=${monthParam(shiftMonth(monthStart, -1))}`} className="btn-ghost" aria-label="Previous month">
              ‹
            </Link>
            <Link href="/app/calendar/month" className="btn-ghost">
              This month
            </Link>
            <Link href={`/app/calendar/month?m=${monthParam(shiftMonth(monthStart, 1))}`} className="btn-ghost" aria-label="Next month">
              ›
            </Link>
          </span>
        </nav>
      </header>

      <PhoneCalendarsOffer />

      <section className="hidden sm:block" aria-label={title}>
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-md border" style={{ borderColor: "var(--border-faint)", background: "var(--border-faint)" }}>
          {WEEKDAYS.map((day) => (
            <div key={day} className="px-2 py-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ background: "var(--bg-page)", color: "var(--text-faint)" }}>
              {day}
            </div>
          ))}
          {weeks.flat().map((cell) => (
            <Link
              key={cell.key}
              href={`/app/calendar?view=1d&day=${cell.key}`}
              className="flex min-h-[6.5rem] flex-col gap-1 p-1.5 transition-colors hover:opacity-90"
              style={{ background: cell.inMonth ? "var(--bg-page)" : "var(--bg-tint)" }}
            >
              <span
                className="tabular inline-flex h-6 w-6 items-center justify-center rounded-full text-[0.75rem] font-semibold"
                style={{
                  background: cell.isToday ? "#f43f5e" : "transparent",
                  color: cell.isToday ? "white" : cell.inMonth ? "var(--text)" : "var(--text-faint)",
                }}
              >
                {cell.day}
              </span>
              {cell.items.map((item) => (
                <span
                  key={`${cell.key}-${item.id}`}
                  className="truncate rounded px-1 py-0.5 text-[0.6875rem]"
                  title={`${item.title} · ${timeLabel(item)}${item.linked ? ` · ${item.linked}` : ""}`}
                  style={{
                    background: item.allDay ? item.color : "transparent",
                    color: item.allDay ? "white" : "var(--text)",
                    borderLeft: item.allDay ? undefined : `3px solid ${item.color}`,
                  }}
                >
                  {item.allDay ? "" : `${formatShortTime(item.startsAt)} `}
                  {item.title}
                </span>
              ))}
              {cell.more > 0 ? (
                <span className="text-[0.6875rem]" style={{ color: "var(--text-muted)" }}>
                  +{cell.more} more
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-4 sm:pt-2" aria-label="Next 30 days">
        <h2 className="hidden text-[0.6875rem] font-semibold uppercase tracking-wider sm:block" style={{ color: "var(--text-faint)" }}>
          Next 30 days
        </h2>
        {agenda.length === 0 ? (
          <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Nothing planned in the next 30 days.
          </p>
        ) : null}
        {agenda.map((day) => (
          <div key={day.key}>
            <Link
              href={`/app/calendar?view=1d&day=${day.key}`}
              className="text-[0.8125rem] font-semibold"
              style={{ color: day.isToday ? "#f43f5e" : "var(--text)" }}
            >
              {day.label}
            </Link>
            <ul className="mt-1.5 space-y-1">
              {day.items.map((item) => (
                <li key={`${day.key}-${item.id}`} className="flex items-baseline gap-3 text-[0.875rem]">
                  <span className="tabular w-[7.5rem] shrink-0 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
                    {timeLabel(item)}
                  </span>
                  <span className="mt-1 inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                  <span className="min-w-0 flex-1 truncate" style={{ color: "var(--text)" }}>
                    {item.title}
                    {item.linked ? (
                      <span className="ml-1.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                        {item.linked}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
