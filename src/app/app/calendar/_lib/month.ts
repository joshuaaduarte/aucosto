// Pure helpers for the month grid and the agenda list (/app/calendar/month).
// Days are local (the server runtime is pinned to the owner's timezone).

export type MonthItem = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  color: string;
  linked: string | null;
};

export type MonthCell = {
  key: string; // YYYY-MM-DD
  day: number;
  inMonth: boolean;
  isToday: boolean;
  items: MonthItem[];
  more: number;
};

const dayKey = (date: Date) => date.toLocaleDateString("en-CA");

/** "2026-12" → the first of that month; anything else → this month. */
export function parseMonthParam(value: string | undefined, now: Date): Date {
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) return new Date(Number(match[1]), month - 1, 1);
  }
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export function monthParam(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(monthStart: Date, by: number): Date {
  return new Date(monthStart.getFullYear(), monthStart.getMonth() + by, 1);
}

/** Monday-first weeks covering the month: the range to fetch. */
export function monthGridRange(monthStart: Date): { from: Date; to: Date; days: number } {
  const first = new Date(monthStart.getFullYear(), monthStart.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const from = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const last = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  const tail = 6 - ((last.getDay() + 6) % 7);
  const to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + tail + 1);
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000);
  return { from, to, days };
}

/** Every day an item touches (a 3-day trip shows on all three). */
function daysTouched(item: MonthItem): string[] {
  const keys: string[] = [];
  const cursor = new Date(item.startsAt.getFullYear(), item.startsAt.getMonth(), item.startsAt.getDate());
  // An item ending exactly at midnight doesn't touch the next day.
  const lastInstant = new Date(Math.max(item.startsAt.getTime(), item.endsAt.getTime() - 1));
  for (let guard = 0; guard < 62 && cursor <= lastInstant; guard += 1) {
    keys.push(dayKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export function buildMonthGrid(monthStart: Date, items: MonthItem[], now: Date, perDay = 3): MonthCell[][] {
  const { from, days } = monthGridRange(monthStart);
  const byDay = new Map<string, MonthItem[]>();
  const sorted = [...items].sort(
    (a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.getTime() - b.startsAt.getTime(),
  );
  for (const item of sorted) {
    for (const key of daysTouched(item)) {
      const list = byDay.get(key) ?? [];
      list.push(item);
      byDay.set(key, list);
    }
  }
  const todayKey = dayKey(now);
  const weeks: MonthCell[][] = [];
  for (let index = 0; index < days; index += 1) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index);
    const key = dayKey(date);
    const list = byDay.get(key) ?? [];
    const cell: MonthCell = {
      key,
      day: date.getDate(),
      inMonth: date.getMonth() === monthStart.getMonth(),
      isToday: key === todayKey,
      items: list.slice(0, perDay),
      more: Math.max(0, list.length - perDay),
    };
    if (index % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1]?.push(cell);
  }
  return weeks;
}

export type AgendaDay = { key: string; label: string; isToday: boolean; items: MonthItem[] };

/** Upcoming days that have something on them, from today on. */
export function buildAgenda(items: MonthItem[], now: Date, days = 30): AgendaDay[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + days);
  const byDay = new Map<string, { date: Date; items: MonthItem[] }>();
  const sorted = [...items]
    .filter((item) => item.endsAt > start && item.startsAt < end)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsAt.getTime() - b.startsAt.getTime());
  for (const item of sorted) {
    for (const key of daysTouched(item)) {
      const [y, m, d] = key.split("-").map(Number);
      const date = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
      if (date < start || date >= end) continue;
      const entry = byDay.get(key) ?? { date, items: [] };
      entry.items.push(item);
      byDay.set(key, entry);
    }
  }
  const todayKey = dayKey(now);
  const tomorrow = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => ({
      key,
      isToday: key === todayKey,
      label:
        key === todayKey
          ? "Today"
          : key === dayKey(tomorrow)
            ? "Tomorrow"
            : entry.date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }),
      items: entry.items,
    }));
}
