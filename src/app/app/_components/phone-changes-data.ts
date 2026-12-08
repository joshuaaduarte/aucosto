import "server-only";
import { loadPhoneChanges } from "@/lib/motion-confirmations";

export type PhoneChangeRow = {
  id: string;
  text: string;
  /** e.g. "You started driving · est." */
  meta: string;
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
 * drives it logged), newest first, for the hub's "From your phone today".
 * Cosmetic: never throws.
 */
export async function loadPhoneChangeRows(userId: string, since: Date, now: Date): Promise<PhoneChangeRow[]> {
  const changes = await loadPhoneChanges(userId, since);
  return changes.map((change) => {
    if (change.kind === "stopped") {
      const why =
        change.reason === "left"
          ? "You started driving"
          : change.tripKind === "drive"
            ? "The drive ended"
            : change.tripKind === "walk"
              ? "The walk ended"
              : "The ride ended";
      return {
        id: change.id,
        text: `Stopped ${change.label} at ${time(change.at)}`,
        meta: `${why}${dayNote(change.at, now)} · est.`,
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
}
