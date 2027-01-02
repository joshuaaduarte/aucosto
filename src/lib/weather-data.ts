// The forecast behind "Right now" (Open-Meteo: free for personal use, no key).
// Only a rounded spot is sent. Kept three hours and shared between requests,
// so a page rarely waits for it; when it's slow or down the page goes without.

import "server-only";
import { unstable_cache } from "next/cache";
import { parseForecast, roughSpot, weatherAt, type HourlyForecast } from "@/lib/weather";
import type { WeatherNow } from "@/lib/task-moment";

const KEEP_SECONDS = 3 * 3600;
const WAIT_MS = 1_000;
const RETRY_MS = 10 * 60_000;

/** After a failure, leave it alone for a while instead of waiting on every page. */
let quietUntil = 0;

// Throws on failure so a bad answer is never the one that's kept.
const readForecast = unstable_cache(
  async (latitude: number, longitude: number): Promise<HourlyForecast> => {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      "&hourly=temperature_2m,precipitation_probability,is_day&temperature_unit=fahrenheit&timeformat=unixtime&timezone=UTC&forecast_days=3";
    const response = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS), cache: "no-store" });
    const forecast = response.ok ? parseForecast(await response.json()) : null;
    if (!forecast) throw new Error(`forecast answered ${response.status}`);
    return forecast;
  },
  ["open-meteo-hourly"],
  { revalidate: KEEP_SECONDS },
);

/** The weather at a spot now, or null. Never throws. */
export async function getWeather(spot: { latitude: number; longitude: number }, now: Date): Promise<WeatherNow | null> {
  if (Date.now() < quietUntil) return null;
  try {
    const { latitude, longitude } = roughSpot(spot);
    return weatherAt(await readForecast(latitude, longitude), now);
  } catch (error) {
    quietUntil = Date.now() + RETRY_MS;
    console.error("[weather] no forecast", error instanceof Error ? error.message : error);
    return null;
  }
}
