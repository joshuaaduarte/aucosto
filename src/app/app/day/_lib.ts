// Plain, serialisable shapes of a day recap for the client components.

import type { Confidence, DayStop, StopStatus } from "@/lib/day-stops";
import { legBetween } from "@/lib/day-stops";

export type StopView = {
  id: string;
  title: string;
  /** "8:20 to 8:40 PM" */
  when: string;
  minutes: number;
  status: StopStatus;
  emoji: string;
  category: string | null;
  /** What a yes logs ("Dinner at Dave's Hot Chicken"). */
  label: string | null;
  /** What covered it, or what you logged it as. */
  as: string | null;
  confidence: Confidence;
  why: string | null;
  options: Array<{ name: string; emoji: string }>;
  latitude: number;
  longitude: number;
  /** Getting here from the stop before. */
  leg: { text: string; by: "drive" | "walk" } | null;
};

const clock = (date: Date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export function durationWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function whenWords(stop: DayStop, from: Date, to: Date): string {
  const early = stop.arrivedAt < from;
  const late = stop.endsAt !== null && stop.endsAt > to;
  if (!stop.endsAt) return early ? "All day so far" : `Since ${clock(stop.arrivedAt)}`;
  if (early && late) return "All day";
  if (early) return `Until ${clock(stop.endsAt)}`;
  if (late) return `From ${clock(stop.arrivedAt)}`;
  return `${clock(stop.arrivedAt)} to ${stop.endEstimated ? "about " : ""}${clock(stop.endsAt)}`;
}

export function stopViews(stops: DayStop[], from: Date, to: Date): StopView[] {
  return stops.map((stop, index) => {
    const leg = index > 0 ? legBetween(stops[index - 1]!, stop) : null;
    return {
      id: stop.id,
      title: stop.status === "ask" && stop.guess.confidence === "ask" ? (stop.area ?? "Somewhere new") : stop.title,
      when: whenWords(stop, from, to),
      minutes: stop.minutes,
      status: stop.status,
      emoji: stop.status === "ask" && stop.guess.confidence === "ask" ? "❓" : stop.status === "home" ? "🏠" : (stop.guess.activity?.emoji ?? "📍"),
      category: stop.guess.activity?.category ?? null,
      // Not sure enough to lead with a name: the top guess joins the choices.
      label: stop.guess.confidence === "ask" ? null : (stop.guess.activity?.label ?? null),
      as: stop.as,
      confidence: stop.guess.confidence,
      why: stop.guess.why,
      options: [
        ...(stop.guess.confidence === "ask" && stop.guess.name && stop.guess.activity
          ? [{ name: stop.guess.name, emoji: stop.guess.activity.emoji }]
          : []),
        ...stop.guess.options.map((option) => ({ name: option.name, emoji: option.activity.emoji })),
      ],
      latitude: stop.spots[0]!.latitude,
      longitude: stop.spots[0]!.longitude,
      leg: leg
        ? { by: leg.by, text: `${leg.miles} mi${leg.minutes ? `, ${durationWords(leg.minutes)}` : ""}` }
        : null,
    };
  });
}

/** "4 stops, 9.2 miles, out for 3h 5m" */
export function summaryLine(summary: { places: number; miles: number; outMinutes: number }): string {
  if (summary.places === 0) return "Home all day";
  const parts = [`${summary.places} ${summary.places === 1 ? "stop" : "stops"}`];
  if (summary.miles >= 0.5) parts.push(`about ${summary.miles} miles`);
  parts.push(`out for ${durationWords(summary.outMinutes)}`);
  return parts.join(", ");
}

export function dayParam(date: Date): string {
  return date.toLocaleDateString("en-CA");
}
