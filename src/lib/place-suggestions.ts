// Places worth saving, guessed from the stays the iPhone noticed (CLVisit).
// Pure rules, run in the app's web view on the phone: the stays and their
// coordinates never go to the server. Tested in tests/place-suggestions.test.ts.
//
// Stays within ~150 m are one spot. The spot with the most night hours is
// Home; of the rest, the one with the most weekday working hours is Work;
// any other spot you've been to on two days (or three times) is offered
// under a name the phone looks up.

export type Stay = {
  latitude: number;
  longitude: number;
  arrivedAt: Date;
  /** Missing while you're still there. */
  departedAt: Date | null;
  /** Already inside a saved place. */
  saved: boolean;
};

export type PlaceSuggestion = {
  /** Stable for a spot (rounded coordinates): what "Not now" remembers. */
  key: string;
  kind: "home" | "work" | "other";
  /** "Home", "Work", or null: look the name up on the phone. */
  name: string | null;
  latitude: number;
  longitude: number;
  visits: number;
  days: number;
  minutes: number;
  /** What arriving there would start by default. */
  starts: { label: string; category: string } | null;
};

const MINUTE = 60_000;
const CLUSTER_METERS = 150;
const MAX_STAY_MS = 24 * 60 * MINUTE;
const HOME_NIGHT_MINUTES = 180;
const WORK_MINUTES = 120;
const OTHER_MINUTES = 30;

export function metersBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Minutes of [start, end) that fall where `inside(date)` holds, sampled every 10 minutes. */
function minutesWhere(start: number, end: number, inside: (at: Date) => boolean): number {
  const step = 10 * MINUTE;
  let minutes = 0;
  for (let at = start; at < end; at += step) {
    if (inside(new Date(at))) minutes += Math.min(step, end - at) / MINUTE;
  }
  return minutes;
}

const isNight = (at: Date) => at.getHours() < 5;
const isWorkHours = (at: Date) => at.getDay() >= 1 && at.getDay() <= 5 && at.getHours() >= 9 && at.getHours() < 17;
const dayKey = (at: Date) => `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;

type Cluster = {
  latitude: number;
  longitude: number;
  stays: Stay[];
  saved: boolean;
  minutes: number;
  night: number;
  work: number;
  days: Set<string>;
};

export function suggestPlaces(input: {
  stays: Stay[];
  now: Date;
  /** Names already saved, so Home and Work aren't offered twice. */
  savedNames: string[];
  dismissed?: string[];
  limit?: number;
}): PlaceSuggestion[] {
  const clusters: Cluster[] = [];
  for (const stay of [...input.stays].sort((a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime())) {
    const start = stay.arrivedAt.getTime();
    const end = Math.min((stay.departedAt ?? input.now).getTime(), start + MAX_STAY_MS, input.now.getTime());
    if (!(end > start)) continue;
    let cluster = clusters.find((candidate) => metersBetween(candidate, stay) <= CLUSTER_METERS);
    if (!cluster) {
      cluster = {
        latitude: stay.latitude,
        longitude: stay.longitude,
        stays: [],
        saved: false,
        minutes: 0,
        night: 0,
        work: 0,
        days: new Set(),
      };
      clusters.push(cluster);
    }
    // Centre of the spot: the running mean of its stays.
    const count = cluster.stays.length;
    cluster.latitude = (cluster.latitude * count + stay.latitude) / (count + 1);
    cluster.longitude = (cluster.longitude * count + stay.longitude) / (count + 1);
    cluster.stays.push(stay);
    cluster.saved ||= stay.saved;
    cluster.minutes += (end - start) / MINUTE;
    cluster.night += minutesWhere(start, end, isNight);
    cluster.work += minutesWhere(start, end, isWorkHours);
    cluster.days.add(dayKey(stay.arrivedAt));
  }

  const has = (pattern: RegExp) => input.savedNames.some((name) => pattern.test(name.trim()));
  const dismissed = new Set(input.dismissed ?? []);
  const keyOf = (cluster: Cluster) => `${cluster.latitude.toFixed(3)},${cluster.longitude.toFixed(3)}`;
  const open = clusters.filter((cluster) => !cluster.saved);
  const out: PlaceSuggestion[] = [];
  const taken = new Set<Cluster>();
  const push = (cluster: Cluster, kind: PlaceSuggestion["kind"], name: string | null, starts: PlaceSuggestion["starts"]) => {
    taken.add(cluster);
    if (dismissed.has(keyOf(cluster))) return;
    out.push({
      key: keyOf(cluster),
      kind,
      name,
      latitude: cluster.latitude,
      longitude: cluster.longitude,
      visits: cluster.stays.length,
      days: cluster.days.size,
      minutes: Math.round(cluster.minutes),
      starts,
    });
  };

  // Home is judged over every spot, saved or not, so a saved Home under
  // another name ("Apartment") isn't mistaken for a second one.
  const home = [...clusters].sort((a, b) => b.night - a.night)[0];
  if (home && home.night >= HOME_NIGHT_MINUTES) {
    taken.add(home);
    if (!home.saved && !has(/^(home|house|apartment)$/i)) push(home, "home", "Home", null);
  }
  const work = open.filter((cluster) => !taken.has(cluster)).sort((a, b) => b.work - a.work)[0];
  if (work && work.work >= WORK_MINUTES && !has(/^(work|office)$/i)) {
    push(work, "work", "Work", { label: "Work", category: "work" });
  }
  const others = open
    .filter((cluster) => !taken.has(cluster))
    .filter((cluster) => (cluster.days.size >= 2 || cluster.stays.length >= 3) && cluster.minutes >= OTHER_MINUTES)
    .sort((a, b) => b.stays.length - a.stays.length || b.minutes - a.minutes);
  for (const cluster of others) push(cluster, "other", null, null);
  return out.slice(0, input.limit ?? 5);
}

/** "3 visits on 2 days, 4h 10m" */
export function suggestionDetail(suggestion: PlaceSuggestion): string {
  const hours = Math.floor(suggestion.minutes / 60);
  const rest = suggestion.minutes % 60;
  const time = hours ? (rest ? `${hours}h ${rest}m` : `${hours}h`) : `${rest}m`;
  const visits = `${suggestion.visits} ${suggestion.visits === 1 ? "stay" : "stays"}`;
  const days = suggestion.days > 1 ? ` on ${suggestion.days} days` : "";
  return `${visits}${days}, ${time}`;
}
