// A small in-memory cache for answers about days that are already over. The
// all-time event roll-up reads every event ever logged, yet only today's part
// can still grow, so the past is kept for a while and only today is read fresh.
// Lives as long as the server instance does; a new one just reads again.

type Entry<T> = { value: Promise<T>; expiresAt: number };

export function createPastDaysCache<T>(options: { ttlMs: number; maxEntries: number }) {
  const entries = new Map<string, Entry<T>>();
  return {
    get(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > now) return hit.value;
      entries.delete(key);
      const value = load();
      const entry = { value, expiresAt: now + options.ttlMs };
      entries.set(key, entry);
      // A failed read must not stick around for the whole window.
      value.catch(() => {
        if (entries.get(key) === entry) entries.delete(key);
      });
      while (entries.size > options.maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      return value;
    },
  };
}
