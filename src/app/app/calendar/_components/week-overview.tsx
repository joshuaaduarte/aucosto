import { Card, SectionLabel } from "@/components/ui";
import type { CalendarItem } from "@/generated/prisma/client";
import {
  type buildWeekDays,
  formatCalendarTimeRange,
  groupForDay,
  calendarItemColor,
} from "../_lib/derive";
import { blockWorkLabel, isBlockClosed, type BlockWork } from "@/lib/block-work";
import { fmtMinutes, type DayWorkload } from "@/lib/plan-load";

export function WeekOverview({
  weekDays,
  weekItems,
  work,
  load,
}: {
  weekDays: ReturnType<typeof buildWeekDays>;
  weekItems: CalendarItem[];
  /** Linked time per block: worked blocks read like done ones. */
  work?: Map<string, BlockWork>;
  /** How full each day is, keyed by day.key. */
  load?: Map<string, DayWorkload | null>;
}) {
  const days = [...(load?.values() ?? [])].filter((d): d is DayWorkload => Boolean(d));
  const plannedTotal = days.reduce((sum, d) => sum + d.plannedMinutes, 0);
  const overCapDays = days.filter((d) => d.overCap).length;
  const weekLine =
    plannedTotal > 0
      ? `${fmtMinutes(plannedTotal)} planned${overCapDays > 0 ? ` · ${overCapDays} day${overCapDays === 1 ? "" : "s"} over the 8-block cap` : ""}`
      : null;
  return (
    <Card as="details" padding="none" className="group p-4 sm:p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <div>
          <SectionLabel>The week</SectionLabel>
          <h2
            className="mt-1 text-[1.0625rem] font-semibold tracking-tight"
            style={{ color: "var(--text)" }}
          >
            Next seven days at a glance
          </h2>
          {weekLine ? (
            <p className="mt-0.5 text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }} data-testid="week-load">
              {weekLine}
            </p>
          ) : null}
        </div>
        <p className="text-[0.75rem] transition-transform group-open:rotate-180" style={{ color: "var(--text-faint)" }}>
          v
        </p>
      </summary>

      <div className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-7">
        {weekDays.map((day) => {
          const items = groupForDay(weekItems, day.date);
          const doneCount = items.filter((item) =>
            isBlockClosed(item.status, work?.get(item.id)),
          ).length;
          return (
            <section
              key={day.key}
              className="rounded-md p-3"
              style={{
                background: "var(--bg-page)",
                border: "1px solid var(--border-faint)",
              }}
            >
              <div
                className="pb-2"
                style={{ borderBottom: "1px solid var(--border-faint)" }}
              >
                <SectionLabel>{day.label}</SectionLabel>
                <p
                  className="mt-0.5 text-[0.8125rem] font-semibold tracking-tight"
                  style={{ color: "var(--text)" }}
                >
                  {day.monthDay}
                </p>
                {(() => {
                  const dayLoad = load?.get(day.key);
                  if (!dayLoad) return null;
                  const hours = fmtMinutes(dayLoad.plannedMinutes);
                  return (
                    <p
                      className="mt-0.5 text-[0.6875rem] tabular"
                      style={{ color: dayLoad.overCap ? "var(--attention)" : "var(--text-faint)" }}
                    >
                      {hours} planned · {dayLoad.blockCount} block{dayLoad.blockCount === 1 ? "" : "s"}
                    </p>
                  );
                })()}
                {doneCount > 0 ? (
                  <p
                    className="mt-0.5 text-[0.6875rem] tabular"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {doneCount} of {items.length} done
                  </p>
                ) : null}
              </div>

              <div className="mt-2 space-y-1.5">
                {items.length === 0 ? (
                  <p
                    className="text-[0.75rem]"
                    style={{ color: "var(--text-faint)" }}
                  >
                    Open
                  </p>
                ) : (
                  items.map((item) => {
                    const itemWork = work?.get(item.id);
                    const closed = isBlockClosed(item.status, itemWork);
                    const workLabel = blockWorkLabel(item, itemWork);
                    return (
                    <article
                      key={item.id}
                      className="rounded px-2 py-1.5"
                      style={{ background: "var(--bg-tint)", opacity: closed ? 0.7 : 1 }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            background: closed
                              ? "var(--text-faint)"
                              : calendarItemColor(item),
                          }}
                        />
                        <p
                          className="truncate text-[0.75rem] font-medium leading-snug"
                          style={{ color: "var(--text)" }}
                        >
                          {item.title}
                        </p>
                      </div>
                      <p
                        className="mt-0.5 pl-3 text-[0.6875rem]"
                        style={{ color: "var(--text-faint)" }}
                      >
                        {formatCalendarTimeRange(item)}
                        {workLabel ? ` · ${workLabel}` : ""}
                      </p>
                    </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </Card>
  );
}
