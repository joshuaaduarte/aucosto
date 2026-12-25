// The same event often arrives through two connected calendars ("Christmas
// Day" from both holiday calendars, a meeting on work and personal). Show it
// once. Only connected calendars' events are compared; blocks made in Aucosto
// are never dropped. Pure; tested in tests/calendar-twins.test.ts.

type Twinable = { title: string; startsAt: Date; endsAt: Date; allDay: boolean; sourceTool: string | null };

const plain = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Keeps the first of each set of twins, in the order given. */
export function dropFeedTwins<T extends Twinable>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (item.sourceTool !== "feed") return true;
    const name = plain(item.title);
    if (!name) return true;
    const key = `${name}|${item.allDay}|${item.startsAt.getTime()}|${item.endsAt.getTime()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
