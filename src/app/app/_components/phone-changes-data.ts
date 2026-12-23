import "server-only";
import { loadPhoneChanges } from "@/lib/motion-confirmations";
import { MAC_LOG_PREFIX } from "@/lib/mac-memory-data";
import { listMacAutoLogs } from "@/lib/services/mac-memory";
import { listAutoLoggedStops } from "@/lib/services/stops";

export type PhoneChangeRow = {
  id: string;
  text: string;
  /** e.g. "You started driving · est." */
  meta: string;
  /** Set when the timer can pick up again after the walk: the button's label. */
  resume?: string;
};

const time = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function dayNote(date: Date, now: Date): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (date >= today) return "";
  return date.getTime() >= today.getTime() - 24 * 60 * 60 * 1000
    ? " · Yesterday"
    : ` · ${date.toLocaleDateString("en-US", { weekday: "short" })}`;
}

function minutesLabel(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${Math.floor(minutes / 60)}h`;
}

/**
 * What the phone's motion record changed since `since` (timers it stopped,
 * drives it logged), newest first, for the hub's "Filled in for you".
 * Cosmetic: never throws.
 */
export async function loadPhoneChangeRows(userId: string, since: Date, now: Date): Promise<PhoneChangeRow[]> {
  const [changes, stops, macLogs] = await Promise.all([
    loadPhoneChanges(userId, since),
    listAutoLoggedStops(userId, since),
    listMacAutoLogs(userId, since),
  ]);
  // Mac time an "always" answer logged once its day was over.
  const macRows: PhoneChangeRow[] = macLogs.map((log) => ({
    id: `${MAC_LOG_PREFIX}${log.entryId}`,
    text: `Logged ${log.label}, ${time(log.start)}–${time(log.end)}`,
    meta: `${minutesLabel(Math.round((log.end.getTime() - log.start.getTime()) / 60000))}${dayNote(log.start, now)} · your answer for ${log.scope} · est.`,
  }));
  // Stops nobody answered by the end of their day, logged the next morning.
  const stopRows: PhoneChangeRow[] = stops.map((stop) => ({
    id: stop.id,
    text: `Logged ${stop.label}, ${time(stop.start)}–${time(stop.end)}`,
    meta: `${minutesLabel(Math.round((stop.end.getTime() - stop.start.getTime()) / 60000))}${dayNote(stop.start, now)} · your phone stopped here · est.`,
  }));
  const changeRows = changes.map((change): PhoneChangeRow => {
    if (change.kind === "started") {
      return {
        id: change.id,
        text: `Started ${change.label} at ${time(change.at)}`,
        meta: `You arrived${change.place ? ` at ${change.place}` : ""}${dayNote(change.at, now)} · est.${change.linked ? " · linked to your plan" : ""}`,
      };
    }
    if (change.kind === "stopped" && change.reason === "ran_long") {
      return {
        id: change.id,
        text: `Stopped ${change.label} at ${time(change.at)}`,
        meta: `Ran long, no answer${dayNote(change.at, now)} · est.`,
      };
    }
    if (change.kind === "stopped") {
      const why =
        change.reason === "left_place"
          ? `You left${change.place ? ` ${change.place}` : ""}`
          : change.reason === "left"
          ? change.tripKind === "walk"
            ? "You left for a walk"
            : "You started driving"
          : change.tripKind === "drive"
            ? "The drive ended"
            : change.tripKind === "walk"
              ? "The walk ended"
              : "The ride ended";
      return {
        id: change.id,
        text: `Stopped ${change.label} at ${time(change.at)}`,
        meta: `${why}${change.resumeAt ? `, back ${time(change.resumeAt)}` : ""}${dayNote(change.at, now)} · est.`,
        ...(change.resumeAt ? { resume: "Resume" } : {}),
      };
    }
    const endsAt = change.endsAt ?? change.at;
    const minutes = Math.round((endsAt.getTime() - change.at.getTime()) / 60000);
    return {
      id: change.id,
      text: `Logged ${change.label}, ${time(change.at)}–${time(endsAt)}`,
      meta: `${minutesLabel(minutes)}${dayNote(change.at, now)} · est.${change.linked ? " · linked to your plan" : ""}`,
    };
  });
  return [...changeRows, ...stopRows, ...macRows];
}
