// Reading an Open-Meteo hourly forecast for one moment. Pure; the fetch is in
// src/lib/weather-data.ts. A forecast covers days ahead and the hour is picked
// here, so an answer kept for a few hours still describes the right hour.

import type { WeatherNow } from "@/lib/task-moment";

export type HourlyForecast = {
  /** Unix seconds, one per hour. */
  time: number[];
  temp: Array<number | null>;
  rain: Array<number | null>;
  day: Array<number | null>;
};

const numbers = (value: unknown): Array<number | null> | null =>
  Array.isArray(value) ? value.map((item) => (typeof item === "number" && Number.isFinite(item) ? item : null)) : null;

export function parseForecast(body: unknown): HourlyForecast | null {
  const hourly = (body as { hourly?: Record<string, unknown> } | null)?.hourly;
  const time = numbers(hourly?.time);
  const temp = numbers(hourly?.temperature_2m);
  const rain = numbers(hourly?.precipitation_probability);
  const day = numbers(hourly?.is_day);
  if (!time || !temp || !rain || !day || time.length === 0 || time.some((at) => at === null)) return null;
  return { time: time as number[], temp, rain, day };
}

/** The hour `now` falls in, with the highest rain chance over the next two hours. Null outside the forecast. */
export function weatherAt(forecast: HourlyForecast, now: Date): WeatherNow | null {
  const seconds = now.getTime() / 1000;
  const index = forecast.time.findIndex((start) => seconds >= start && seconds < start + 3600);
  const temp = forecast.temp[index];
  const day = forecast.day[index];
  const rain = forecast.rain.slice(index, index + 2).filter((value): value is number => value !== null);
  if (index < 0 || typeof temp !== "number" || typeof day !== "number" || rain.length === 0) return null;
  return { temp: Math.round(temp), rainChance: Math.max(...rain), daylight: day === 1 };
}

/** One decimal, about 7 miles: enough for weather, not an address. */
export function roughSpot(spot: { latitude: number; longitude: number }): { latitude: number; longitude: number } {
  return { latitude: Math.round(spot.latitude * 10) / 10, longitude: Math.round(spot.longitude * 10) / 10 };
}
