import { listUpcomingCalendarItems } from "@/lib/services/calendar";
import { listBlockWork } from "@/lib/services/time-calendar";
import { isBlockClosed } from "@/lib/block-work";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { WidgetCard } from "./widget-card";

function formatWhen(date: Date) {
  // "Wed 3:00 PM" is ambiguous at a glance — today and next Wednesday read
  // the same. Say "Today" / "Tomorrow" when that's what it is.
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / 86_400_000,
  );
  const time = date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  if (diffDays === 0) return `Today ${time}`;
  if (diffDays === 1) return `Tomorrow ${time}`;
  return `${date.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

export async function CalendarWidget() {
  const userId = await resolveActiveUserId();
  // Blocks already worked (finished time linked) or marked done aren't
  // "next up" any more, even while their window is still open.
  const upcoming = await listUpcomingCalendarItems(userId, { limit: 10 });
  const work = await listBlockWork(userId, upcoming);
  const items = upcoming
    .filter((item) => !isBlockClosed(item.status, work.get(item.id)))
    .slice(0, 3);
  const next = items[0] ?? null;

  return (
    <WidgetCard name="Calendar" href="/app/calendar">
      {!next ? (
        <div className="space-y-2">
          <p
            className="text-[0.9375rem] font-semibold tracking-tight"
            style={{ color: "var(--text)" }}
          >
            Nothing scheduled yet.
          </p>
          <p
            className="text-[0.8125rem] leading-relaxed"
            style={{ color: "var(--text-muted)" }}
          >
            Add one block and the week will have somewhere to begin.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <p
              className="text-[0.6875rem] font-medium uppercase tracking-wider"
              style={{ color: "var(--text-faint)" }}
            >
              Next up
            </p>
            <p
              className="mt-0.5 text-[1rem] font-semibold tracking-tight"
              style={{ color: "var(--text)" }}
            >
              {next.title}
            </p>
            <p
              className="mt-0.5 text-[0.75rem]"
              style={{ color: "var(--text-muted)" }}
            >
              {formatWhen(next.startsAt)}
            </p>
          </div>

          {items.length > 1 && (
            <ol
              className="space-y-1.5 pt-2"
              style={{ borderTop: "1px solid var(--border-faint)" }}
            >
              {items.slice(1).map((item) => (
                <li
                  key={item.id}
                  className="flex items-baseline justify-between gap-2"
                >
                  <span
                    className="truncate text-[0.8125rem]"
                    style={{ color: "var(--text)" }}
                  >
                    {item.title}
                  </span>
                  <span
                    className="shrink-0 text-[0.6875rem] tabular"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {formatWhen(item.startsAt)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </WidgetCard>
  );
}
