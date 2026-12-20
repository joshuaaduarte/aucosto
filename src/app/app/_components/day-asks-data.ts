import "server-only";
import { loadDayRecap, type RecapScope } from "@/lib/day-recap";
import { durationWords, dayParam, stopViews, type StopView } from "../day/_lib";

export type DayAsk = { day: string; title: string; detail: string; stops: StopView[]; home: { latitude: number; longitude: number } | null };

/** Days (yesterday, today) with stops still to answer, for Today's For you list. Never throws. */
export async function loadDayAsks(scope: RecapScope, now: Date): Promise<DayAsk[]> {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  try {
    const recaps = await Promise.all([loadDayRecap(scope, now, now), loadDayRecap(scope, yesterday, now)]);
    return recaps.flatMap((recap, index) => {
      const { summary } = recap;
      if (summary.asks === 0) return [];
      return [
        {
          day: dayParam(recap.from),
          title: index === 0 ? "Your day so far" : "Yesterday's stops",
          detail: `${summary.places} ${summary.places === 1 ? "stop" : "stops"}, out ${durationWords(summary.outMinutes)}, ${summary.asks} to check`,
          stops: stopViews(recap.stops, recap.from, recap.to),
          home: recap.home,
        },
      ];
    });
  } catch (error) {
    console.error("[day-asks] load failed", error);
    return [];
  }
}
