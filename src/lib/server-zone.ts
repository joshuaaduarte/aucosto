// Which time zone the server runs in. Pure rules + the one place that sets it.
//
// Every "today", week boundary and toLocale*() on the server uses
// process.env.TZ (src/instrumentation.ts pins the home zone at boot). When the
// owner's phone lands somewhere else it reports its zone, which is kept in
// User.timezone, and every entry point that knows the owner applies it before
// any day math runs. One owner per deployment, so one zone per process.
//
// Only phones report: a computer left at home would flip it back.
// Tested in tests/server-zone.test.ts.

const FALLBACK_ZONE = "America/Los_Angeles";

export function homeZone(): string {
  return process.env.APP_TIMEZONE || FALLBACK_ZONE;
}

/** A named zone ("America/Chicago"). Bare offsets and "UTC" don't count. */
export function isNamedZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length > 64 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(zone)) return false;
  if (zone.startsWith("Etc/")) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The zone to run in for a saved User.timezone ("UTC" = never set → home). */
export function zoneOrHome(saved: string | null | undefined): string {
  return isNamedZone(saved) ? saved : homeZone();
}

/** Node re-reads TZ when it is assigned, so this takes effect at once. */
export function applyServerZone(saved: string | null | undefined): string {
  const zone = zoneOrHome(saved);
  if (process.env.TZ !== zone) process.env.TZ = zone;
  return zone;
}

export function isPhoneUserAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && /AucostoApp\/|iPhone|Android.*Mobile/.test(userAgent);
}

/** Do two zones read the same on the clock right now? (Phoenix = Denver in winter.) */
export function sameClock(a: string, b: string, at: Date): boolean {
  if (a === b) return true;
  const read = (timeZone: string) =>
    at.toLocaleString("en-US", { timeZone, dateStyle: "short", timeStyle: "short" });
  return read(a) === read(b);
}

/** "Central Time", for "Times are in Central Time while you're away." */
export function zoneName(zone: string, at: Date): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? zone;
}
