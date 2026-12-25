// Where you stopped today → what you were doing. Pure rules for the day
// recap (/app/day, Today's "Your day" row); tested in tests/day-stops.test.ts.
//
// The iPhone app reports stays (CLVisit: a spot, an arrival, maybe a
// departure) with the businesses Apple Maps knows nearby. Three steps here:
// 1. tidyStops: iOS's raw stays overlap, repeat and sometimes miss a
//    departure by days. Clean them into one line of stops.
// 2. guessStop: who was it? A saved place wins; else nearby businesses are
//    ranked by distance, whether they fit the hour and the length of the
//    stay, what you answered at that spot before, a card charge, and the
//    calendar.
// 3. stopActivity: a name becomes something worth logging ("Trader Joe's" →
//    "Groceries at Trader Joe's", errands).
// A guess is only ever offered; a tap logs it (src/lib/day-recap.ts).

import { isHomePlace } from "@/lib/location-visits";
import { metersBetween } from "@/lib/place-suggestions";
import { driveMiles, driveMinutes } from "@/lib/places-travel";
import type { SavedPlaceRecord } from "@/lib/places-sync";

const MINUTE = 60_000;
/** Shorter is a red light or a drop-off, not a stop. */
export const MIN_STOP_MINUTES = 5;
/** Overlapping stays this close are one stop seen twice. */
const SAME_SPOT_M = 200;
const OVERLAP_SPOT_M = 350;
/** Back at the same spot within this long: never really left. */
const REJOIN_MS = 10 * MINUTE;
/** Answers given within this of a spot count as "here before". */
const MEMORY_M = 120;

export type Spot = { latitude: number; longitude: number };
export type StopCandidate = { name: string; category: string | null; meters: number };

export type RawStop = Spot & {
  id: string;
  arrivedAt: Date;
  departedAt: Date | null;
  candidates: StopCandidate[];
  /** Street address or area, when Apple knew one. */
  area: string | null;
};

export type TidyStop = RawStop & {
  /** Every spot iOS reported for this stop. */
  spots: Spot[];
  /** Null only while you're still there. */
  endsAt: Date | null;
  /** iOS never said when you left: the end is the next arrival. */
  endEstimated: boolean;
};

export function stopId(arrivedAt: Date): string {
  return `stop:${Math.floor(arrivedAt.getTime() / 1000)}`;
}

export function isStopId(id: string): boolean {
  return /^stop:\d{9,11}$/.test(id);
}

function nearest(a: { spots: Spot[] }, b: Spot): number {
  return Math.min(...a.spots.map((spot) => metersBetween(spot, b)));
}

function mergeCandidates(a: StopCandidate[], b: StopCandidate[]): StopCandidate[] {
  const byName = new Map<string, StopCandidate>();
  for (const item of [...a, ...b]) {
    const key = item.name.toLowerCase();
    const prior = byName.get(key);
    if (!prior || item.meters < prior.meters) byName.set(key, item);
  }
  return [...byName.values()].sort((x, y) => x.meters - y.meters);
}

/** Raw stays, any order → clean, non-overlapping stops, oldest first. */
export function tidyStops(raw: RawStop[], now: Date): TidyStop[] {
  const ordered = [...raw]
    .filter((stop) => stop.arrivedAt.getTime() <= now.getTime())
    .sort((a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime());
  const out: TidyStop[] = [];
  for (const stop of ordered) {
    const departed =
      stop.departedAt && stop.departedAt.getTime() > stop.arrivedAt.getTime()
        ? new Date(Math.min(stop.departedAt.getTime(), now.getTime()))
        : null;
    const last = out.at(-1);
    if (last) {
      const meters = nearest(last, stop);
      const lastEnd = last.endsAt?.getTime() ?? Infinity;
      const start = stop.arrivedAt.getTime();
      // Seen twice as you walked in: the same minutes, a block apart.
      const twin = meters <= OVERLAP_SPOT_M && start - last.arrivedAt.getTime() <= 5 * MINUTE;
      if (twin || (meters <= SAME_SPOT_M && start <= lastEnd + REJOIN_MS)) {
        last.spots.push({ latitude: stop.latitude, longitude: stop.longitude });
        last.candidates = mergeCandidates(last.candidates, stop.candidates);
        last.area ??= stop.area;
        // A stay with a departure says more than one that never got one.
        if (departed && (last.endsAt === null || departed > last.endsAt || last.endEstimated)) {
          last.endsAt = departed;
          last.endEstimated = false;
        } else if (!departed && !twin) {
          last.endsAt = null;
        }
        continue;
      }
      // Somewhere new: you had left by now, whatever iOS said.
      if (last.endsAt === null || last.endsAt.getTime() > start) {
        last.endsAt = stop.arrivedAt;
        last.endEstimated = true;
      }
    }
    out.push({
      ...stop,
      spots: [{ latitude: stop.latitude, longitude: stop.longitude }],
      endsAt: departed,
      endEstimated: false,
    });
  }
  return out.filter((stop) => minutesOf(stop, now) >= MIN_STOP_MINUTES);
}

export function minutesOf(stop: { arrivedAt: Date; endsAt: Date | null }, now: Date): number {
  return Math.round(((stop.endsAt ?? now).getTime() - stop.arrivedAt.getTime()) / MINUTE);
}

// ── What a place is for ─────────────────────────────────────────────────────

type Kind = {
  emoji: string;
  category: string;
  label: (name: string, at: { hour: number; minutes: number }) => string;
  /** Usual length of a stay, minutes. */
  stay: [number, number];
  /** Hours it makes sense, when that's a real clue. */
  hours?: Array<[number, number]>;
};

const meal = (hour: number) => (hour < 11 ? "Breakfast" : hour < 16 ? "Lunch" : "Dinner");

const KINDS: Record<string, Kind> = {
  food: { emoji: "🍽️", category: "eating", label: (n, at) => `${meal(at.hour)} at ${n}`, stay: [8, 120], hours: [[7, 10], [11, 15], [17, 22]] },
  coffee: { emoji: "☕", category: "eating", label: (n) => `Coffee at ${n}`, stay: [5, 120], hours: [[6, 17]] },
  groceries: { emoji: "🛒", category: "errands", label: (n) => `Groceries at ${n}`, stay: [8, 80], hours: [[7, 22]] },
  shopping: { emoji: "🛍️", category: "errands", label: (n) => `Shopping at ${n}`, stay: [8, 120], hours: [[9, 21]] },
  gas: { emoji: "⛽", category: "errands", label: (n) => `Gas at ${n}`, stay: [5, 15] },
  church: { emoji: "⛪", category: "social", label: (n) => `Church at ${n}`, stay: [15, 150], hours: [[7, 21]] },
  vet: { emoji: "🐾", category: "errands", label: (n) => `Pet visit at ${n}`, stay: [10, 120], hours: [[8, 19]] },
  pets: { emoji: "🐾", category: "errands", label: (n) => `Pet supplies at ${n}`, stay: [8, 60], hours: [[9, 21]] },
  dogs: { emoji: "🐕", category: "rest", label: (n) => `Dog park at ${n}`, stay: [10, 120], hours: [[6, 21]] },
  park: { emoji: "🌳", category: "rest", label: (n) => `Time at ${n}`, stay: [15, 240], hours: [[6, 21]] },
  gym: { emoji: "💪", category: "exercise", label: (n) => `Workout at ${n}`, stay: [25, 130], hours: [[5, 22]] },
  fun: { emoji: "🎟️", category: "entertainment", label: (n) => `Out at ${n}`, stay: [45, 300], hours: [[10, 24]] },
  drinks: { emoji: "🍻", category: "social", label: (n) => `Out at ${n}`, stay: [30, 240], hours: [[16, 24]] },
  health: { emoji: "🩺", category: "errands", label: (n) => `Appointment at ${n}`, stay: [15, 180], hours: [[7, 19]] },
  errand: { emoji: "📍", category: "errands", label: (n) => `Errand at ${n}`, stay: [5, 60], hours: [[8, 19]] },
  charge: { emoji: "🔌", category: "errands", label: (n) => `Charging at ${n}`, stay: [15, 60] },
  travel: { emoji: "✈️", category: "commute", label: (n) => `At ${n}`, stay: [10, 240] },
  work: { emoji: "💼", category: "work", label: () => "Work", stay: [60, 720], hours: [[7, 19]] },
  home: { emoji: "🏠", category: "rest", label: () => "Home", stay: [0, 5000] },
  other: { emoji: "📍", category: "", label: (n) => n, stay: [5, 240] },
};

/** Apple Maps categories (MKPOICategory…, prefix dropped) → a kind. */
const APPLE: Record<string, keyof typeof KINDS> = {
  Restaurant: "food", Bakery: "coffee", Cafe: "coffee", FoodMarket: "groceries",
  Brewery: "drinks", Winery: "drinks", Distillery: "drinks", Nightlife: "drinks",
  Store: "shopping", GasStation: "gas", EVCharger: "charge",
  ReligiousSite: "church", AnimalService: "vet",
  Park: "park", NationalPark: "park", Beach: "park", Campground: "park", Hiking: "park",
  FitnessCenter: "gym", Swimming: "gym", Tennis: "gym", RockClimbing: "gym", Golf: "gym",
  MovieTheater: "fun", Theater: "fun", Museum: "fun", Stadium: "fun", Aquarium: "fun", Zoo: "fun",
  AmusementPark: "fun", MusicVenue: "fun", Bowling: "fun", Landmark: "fun", Castle: "fun",
  Hospital: "health", Pharmacy: "errand", Bank: "errand", PostOffice: "errand", Laundry: "errand",
  Beauty: "errand", Spa: "errand", AutomotiveRepair: "errand", Library: "errand", School: "errand", University: "errand",
  Airport: "travel", Hotel: "travel",
};

/** Things on a map you don't visit. */
const NOT_A_VISIT = new Set(["ATM", "Parking", "Restroom", "PublicTransport", "Mailbox", "CarRental"]);
const NOT_A_VISIT_NAME = /\b(atm|bitcoin|coinstar|locker|collection box|bus stop|public parking|parking lot|stairs|restroom|elevator|self.?storage|helpline)\b|\bstop$/i;

/** Names that say more than the map category does. First match wins. */
const BY_NAME: Array<[RegExp, keyof typeof KINDS]> = [
  [/\bdog (park|run)\b/i, "dogs"],
  [/\b(petsmart|petco|pet food express|pet supplies|pet club)\b/i, "pets"],
  [/\b(animal|pet|veterinary) (hospital|clinic|care)\b|\bvet(erinary)?\b/i, "vet"],
  [/\b(trader joe'?s?|whole foods|safeway|costco|sprouts|lucky|ranch 99|99 ranch|h mart|grocery|groceries|farmers'? market|supermarket)\b/i, "groceries"],
  [/\b(target|walmart|ikea|home depot|lowe'?s|best buy|mall|outlet)\b/i, "shopping"],
  [/\b(starbucks|peet'?s|philz|dutch bros|coffee|boba)\b/i, "coffee"],
  [/\b(church|cathedral|parish|temple|mosque|synagogue|chapel)\b/i, "church"],
  [/\b(gym|fitness|crossfit|yoga|pilates|climbing)\b/i, "gym"],
  [/\b(work|office|hq)\b/i, "work"],
];

export function kindOf(name: string, category: string | null): keyof typeof KINDS {
  if (isHomePlace(name)) return "home";
  for (const [pattern, kind] of BY_NAME) if (pattern.test(name)) return kind;
  return (category && APPLE[category]) || "other";
}

export type StopActivity = { label: string; category: string | null; emoji: string };

/** What being at `name` for that long, then, usually means. */
export function stopActivity(
  name: string,
  category: string | null,
  arrivedAt: Date,
  minutes: number,
  own?: { startsLabel: string | null; startsCategory: string | null } | null,
): StopActivity {
  const key = kindOf(name, category);
  const kind = KINDS[key]!;
  const base = { emoji: kind.emoji };
  if (own?.startsLabel) {
    return { ...base, label: own.startsLabel, category: own.startsCategory ?? (kind.category || null) };
  }
  // A quick stop at a Costco is the pumps, not the aisles.
  if (/\bcostco\b/i.test(name) && minutes <= 15) {
    return { emoji: KINDS.gas!.emoji, label: `Gas at ${name}`, category: "errands" };
  }
  if (key === "dogs") return { ...base, label: name, category: kind.category };
  return {
    ...base,
    label: kind.label(name, { hour: arrivedAt.getHours(), minutes }).slice(0, 120),
    category: kind.category || null,
  };
}

// ── Who was it? ─────────────────────────────────────────────────────────────

/** An answer you gave before, at a spot. */
export type StopMemory = Spot & { name: string; label: string; category: string | null; at: Date };
export type StopPurchase = { description: string; date: Date };
export type StopEvent = { id: string; title: string; location: string | null; startsAt: Date; endsAt: Date };

export type Confidence = "sure" | "likely" | "ask";
export type StopOption = { name: string; activity: StopActivity };
export type StopGuess = {
  name: string | null;
  activity: StopActivity | null;
  confidence: Confidence;
  /** Why, in a few words, when there's a reason beyond "it's closest". */
  why: string | null;
  /** Other places it could have been, best first. */
  options: StopOption[];
  /** The planned block this was. */
  eventId: string | null;
  savedPlaceId: string | null;
};

const GENERIC = new Set(["the", "a", "and", "of", "at", "cafe", "coffee", "restaurant", "store", "shop", "market", "bar", "grill", "kitchen", "inc", "llc", "co", "company"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’.]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !GENERIC.has(word));
}

/** "DAVES HOT CHICKEN 1042 UNION CITY" is Dave's Hot Chicken. */
export function mentionsName(text: string | null | undefined, name: string): boolean {
  if (!text) return false;
  const wanted = words(name).slice(0, 2);
  if (wanted.length === 0 || wanted.join("").length < 4) return false;
  const have = ` ${words(text).join(" ")} `;
  // Card statements cut and join words ("TRADERJOES"): check both ways.
  const joined = wanted.join("");
  return have.includes(` ${wanted.join(" ")} `) || (joined.length >= 7 && have.replace(/ /g, "").includes(joined));
}

function fit(kind: Kind, hour: number, minutes: number): number {
  const [min, max] = kind.stay;
  const length = minutes < min ? 0.5 : minutes > max ? Math.max(0.3, max / minutes) : 1;
  const open = !kind.hours || kind.hours.some(([from, to]) => hour >= from && hour < to);
  return length * (open ? 1 : 0.45);
}

function dayDistance(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function overlapMs(a: { start: number; end: number }, b: { start: number; end: number }) {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

/** How far from the Home circle a stop can be and still be offered as Home. */
const HOME_NEAR_M = 450;

/** True when the span covers 3 AM local on some night. */
export function coversNight(span: { start: number; end: number }): boolean {
  const start = new Date(span.start);
  for (let day = -1; day <= 2; day++) {
    const three = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day, 3).getTime();
    if (three >= span.start && three <= span.end) return true;
  }
  return false;
}

/** The stop is the planned block: began about then and covers most of it. */
function planFits(event: StopEvent, span: { start: number; end: number }): boolean {
  const block = { start: event.startsAt.getTime(), end: event.endsAt.getTime() };
  const length = block.end - block.start;
  return (
    length > 0 &&
    Math.abs(span.start - block.start) <= 45 * MINUTE &&
    overlapMs(span, block) >= length * 0.6 &&
    span.end - span.start <= length * 3
  );
}

/** "Dinner at Mamani with Mom and Dad" → "Mamani"; else the block's location. */
export function plannedPlace(title: string, location: string | null): string | null {
  const named = /\bat (?!\d|home\b|noon\b|midnight\b)(.+?)(?= with | for | then | \(|[,;]|$)/i.exec(title)?.[1]?.trim();
  if (named && /^(the )?\p{Lu}/u.test(named)) return named.slice(0, 60);
  const place = location?.split(/[,\n]/)[0]?.trim();
  if (!place || /^https?:|^\d+\s|\b(zoom|google meet|teams)\b/i.test(place) || isHomePlace(place)) return null;
  return place.slice(0, 60);
}

function planKind(title: string): Partial<StopActivity> {
  return /\b(breakfast|brunch|lunch|dinner|supper)\b/i.test(title)
    ? { emoji: KINDS.food!.emoji, category: KINDS.food!.category }
    : {};
}

/** A circle's worth of "that's this place" around a saved spot. */
const reach = (place: SavedPlaceRecord) => Math.max(place.radius, 150);

export function guessStop(
  stop: TidyStop,
  context: {
    places: SavedPlaceRecord[];
    memory?: StopMemory[];
    purchases?: StopPurchase[];
    events?: StopEvent[];
    now: Date;
  },
): StopGuess {
  const minutes = minutesOf(stop, context.now);
  const hour = stop.arrivedAt.getHours() + stop.arrivedAt.getMinutes() / 60;
  const span = { start: stop.arrivedAt.getTime(), end: (stop.endsAt ?? context.now).getTime() };
  const memory = (context.memory ?? []).filter((item) => nearest(stop, item) <= MEMORY_M);
  const charged = (name: string) =>
    (context.purchases ?? []).some((item) => {
      // Charges post the same day or up to three days later.
      const days = dayDistance(stop.arrivedAt, item.date);
      return days >= 0 && days <= 3 && mentionsName(item.description, name);
    });
  const planned =
    (context.events ?? [])
      .map((event) => {
        const block = { start: event.startsAt.getTime(), end: event.endsAt.getTime() };
        const shared = overlapMs(span, block);
        return { event, share: shared / Math.max(1, Math.min(span.end - span.start, block.end - block.start)), shared };
      })
      .filter((item) => item.share >= 0.5 && item.shared >= 5 * MINUTE)
      .sort((a, b) => b.shared - a.shared)[0]?.event ?? null;

  type Scored = { name: string; category: string | null; score: number; why: string | null; saved: SavedPlaceRecord | null; remembered: StopMemory | null };
  const scored: Scored[] = [];
  // A night spent near Home is Home, even when the circle sits a building
  // off (an address lookup lands on the street, not your door).
  const overnight = coversNight(span) && minutes >= 4 * 60;
  for (const place of context.places) {
    const meters = nearest(stop, place);
    if (meters > reach(place)) {
      if (isHomePlace(place.name) && meters <= HOME_NEAR_M) {
        scored.push({
          name: place.name,
          category: null,
          // Overnight: as good as inside the circle. Otherwise just one tap away.
          score: overnight ? 3 : 0.05,
          why: overnight ? "you spent the night here" : null,
          saved: place,
          remembered: null,
        });
      }
      continue;
    }
    scored.push({
      name: place.name,
      category: null,
      // Someone put this circle here on purpose: it beats any map listing.
      score: 2.5 + Math.exp(-meters / 120),
      why: null,
      saved: place,
      remembered: null,
    });
  }
  const known = (name: string) => scored.find((item) => mentionsName(name, item.name) || item.name.toLowerCase() === name.toLowerCase());
  for (const item of stop.candidates) {
    if ((item.category && NOT_A_VISIT.has(item.category)) || NOT_A_VISIT_NAME.test(item.name)) continue;
    if (known(item.name)) continue;
    const key = kindOf(item.name, item.category);
    scored.push({
      name: item.name,
      category: item.category,
      score: Math.exp(-item.meters / 45) * fit(KINDS[key]!, hour, minutes) * (key === "other" ? 0.45 : key === "charge" ? 0.4 : 1),
      why: null,
      saved: null,
      remembered: null,
    });
  }
  for (const answer of [...memory].sort((a, b) => b.at.getTime() - a.at.getTime())) {
    let item = scored.find((other) => other.name.toLowerCase() === answer.name.toLowerCase());
    if (!item) {
      item = { name: answer.name, category: null, score: 0.4, why: null, saved: null, remembered: null };
      scored.push(item);
    }
    item.score += item.remembered ? 0.25 : 1.5;
    item.remembered ??= answer;
    item.why = "you've been here before";
  }
  for (const item of scored) {
    if (charged(item.name)) {
      item.score += 1.5;
      item.why = "matches a card charge";
    }
    if (planned && (mentionsName(planned.title, item.name) || mentionsName(planned.location, item.name))) {
      item.score += 2;
      item.why = "on your calendar";
    }
  }
  scored.sort((a, b) => b.score - a.score);

  const activityOf = (item: Scored): StopActivity => {
    if (item.remembered && !item.saved) {
      return {
        ...stopActivity(item.name, item.category, stop.arrivedAt, minutes),
        // "Dinner at Dave's" last time is "Lunch at Dave's" at noon.
        label: item.remembered.label.replace(/^(Breakfast|Lunch|Dinner)(?= at )/, meal(stop.arrivedAt.getHours())),
        category: item.remembered.category,
      };
    }
    return stopActivity(item.name, item.category, stop.arrivedAt, minutes, item.saved);
  };
  const [top, next] = scored;
  // You planned to be somewhere then, and were out just then: the plan names
  // it better than whichever business is closest on the map.
  const fromPlan =
    planned && !top?.saved && !top?.why && planFits(planned, span) ? plannedPlace(planned.title, planned.location) : null;
  if (planned && fromPlan) {
    return {
      name: fromPlan,
      activity: { ...stopActivity(planned.title, null, stop.arrivedAt, minutes), ...planKind(planned.title), label: planned.title },
      confidence: "sure",
      why: "on your calendar",
      options: scored.slice(0, 5).map((item) => ({ name: item.name, activity: activityOf(item) })),
      eventId: planned.id,
      savedPlaceId: null,
    };
  }
  const options = scored.slice(1, 6).map((item) => ({ name: item.name, activity: activityOf(item) }));
  if (!top || top.score < 0.12) {
    if (planned) {
      return {
        name: null,
        activity: { label: planned.title, category: null, emoji: "📅" },
        confidence: "likely",
        why: "on your calendar",
        options: scored.slice(0, 5).map((item) => ({ name: item.name, activity: activityOf(item) })),
        eventId: planned.id,
        savedPlaceId: null,
      };
    }
    return {
      name: null,
      activity: null,
      confidence: "ask",
      why: null,
      options: scored.slice(0, 5).map((item) => ({ name: item.name, activity: activityOf(item) })),
      eventId: null,
      savedPlaceId: null,
    };
  }
  const ratio = next ? top.score / Math.max(0.001, next.score) : Infinity;
  const evidence = Boolean(top.why);
  const confidence: Confidence =
    top.saved || evidence
      ? next && (next.saved || next.why) && ratio < 1.15
        ? "likely"
        : "sure"
      : ratio >= 1.5 && top.score >= 0.35
        ? "likely"
        : "ask";
  let activity = activityOf(top);
  // "Dinner with Ana" is a better name for the evening than the restaurant's.
  if (planned) activity = { ...activity, label: planned.title };
  return {
    name: top.name,
    activity,
    confidence,
    why: planned ? "on your calendar" : top.why,
    options,
    eventId: planned?.id ?? null,
    savedPlaceId: top.saved?.id ?? null,
  };
}

// ── The day ─────────────────────────────────────────────────────────────────

export type StopAnswer =
  | { kind: "confirmed"; name: string; label: string; category: string | null; entryId: string | null }
  | { kind: "skipped" };

export type StopStatus =
  | "home" // Home, or where you're sleeping on a trip: shown, never asked
  | "here" // still there
  | "tracked" // a timer or entry already covers it
  | "logged" // you said yes
  | "skipped"
  | "ask";

export type DayStop = TidyStop & {
  minutes: number;
  guess: StopGuess;
  status: StopStatus;
  /** Name to show: your answer, else the guess, else the area. */
  title: string;
  /** Tracked: what covered it. Logged: the label. */
  as: string | null;
};

/** Shorter than this in the small hours is a late night out, not a night slept. */
const BASE_MIN_MINUTES = 4 * 60;

/**
 * Stops at a place you slept that isn't Home: your parents' house, a hotel.
 * While you're staying there it works like Home: being there says nothing
 * about what you did, so it's shown, never asked and never counted as time
 * accounted for. Every stop back at that spot counts, day or night. An
 * airport overnight doesn't, nor does Home or work, and a nearby place
 * Aucosto is sure about (dinner by the hotel) keeps its own name.
 */
export function stayStopIds(stops: TidyStop[], guesses: ReadonlyMap<string, StopGuess>, now: Date): Set<string> {
  const slept = stops.filter(
    (stop) =>
      minutesOf(stop, now) >= BASE_MIN_MINUTES &&
      coversNight({ start: stop.arrivedAt.getTime(), end: (stop.endsAt ?? now).getTime() }) &&
      !stop.candidates.some((item) => item.category === "Airport") &&
      !["home", "work"].includes(kindOf(guesses.get(stop.id)?.name ?? "", null)),
  );
  const sleptIds = new Set(slept.map((stop) => stop.id));
  return new Set(
    stops
      .filter((stop) => {
        if (sleptIds.has(stop.id)) return true;
        const guess = guesses.get(stop.id);
        return slept.some(
          (base) =>
            stop.spots.some((spot) => nearest(base, spot) <= SAME_SPOT_M) &&
            (guess?.confidence !== "sure" || guess.name === guesses.get(base.id)?.name),
        );
      })
      .map((stop) => stop.id),
  );
}

export type CoverSpan = { label: string; startedAt: Date; endedAt: Date | null };

/** The longest stretch of the stop no entry covers (so nothing is counted twice). */
export function freeSpan(stop: { arrivedAt: Date; endsAt: Date | null }, entries: CoverSpan[], now: Date): { start: Date; end: Date } | null {
  let free: Array<{ start: number; end: number }> = [
    { start: stop.arrivedAt.getTime(), end: (stop.endsAt ?? now).getTime() },
  ];
  for (const entry of entries) {
    const start = entry.startedAt.getTime();
    const end = (entry.endedAt ?? now).getTime();
    free = free.flatMap((piece) => {
      if (end <= piece.start || start >= piece.end) return [piece];
      return [
        { start: piece.start, end: start },
        { start: end, end: piece.end },
      ].filter((part) => part.end > part.start);
    });
  }
  const best = free.sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  if (!best || best.end - best.start < MIN_STOP_MINUTES * MINUTE) return null;
  return { start: new Date(best.start), end: new Date(best.end) };
}

export function buildDay(input: {
  stops: TidyStop[];
  guesses: Map<string, StopGuess>;
  answers: Map<string, StopAnswer>;
  entries: CoverSpan[];
  /** Stops at a place you're sleeping away from home (`stayStopIds`). */
  stays?: ReadonlySet<string>;
  now: Date;
}): DayStop[] {
  return input.stops.map((stop) => {
    const guess = input.guesses.get(stop.id)!;
    const answer = input.answers.get(stop.id);
    const minutes = minutesOf(stop, input.now);
    const base = { ...stop, minutes, guess };
    const title = guess.name ?? guess.activity?.label ?? stop.area ?? "Somewhere new";
    if (answer?.kind === "confirmed" && isHomePlace(answer.name)) return { ...base, status: "home", title: answer.name, as: null };
    if (answer?.kind === "confirmed") return { ...base, status: "logged", title: answer.name, as: answer.label };
    if (guess.name && isHomePlace(guess.name)) return { ...base, status: "home", title, as: null };
    if (input.stays?.has(stop.id)) {
      const name = guess.confidence === "ask" ? null : guess.name;
      return { ...base, status: "home", title: name ?? stop.area ?? "Where you're staying", as: null };
    }
    if (answer?.kind === "skipped") return { ...base, status: "skipped", title, as: null };
    if (!stop.endsAt) return { ...base, status: "here", title, as: null };
    const span = { start: stop.arrivedAt.getTime(), end: stop.endsAt.getTime() };
    let covered = 0;
    let best: { label: string; ms: number } | null = null;
    for (const entry of input.entries) {
      const ms = overlapMs(span, { start: entry.startedAt.getTime(), end: (entry.endedAt ?? input.now).getTime() });
      covered += ms;
      if (ms > 0 && (!best || ms > best.ms)) best = { label: entry.label, ms };
    }
    if (best && covered >= (span.end - span.start) / 2) return { ...base, status: "tracked", title, as: best.label };
    return { ...base, status: "ask", title, as: null };
  });
}

/** Stops whose time touches the day [from, to). */
export function stopsInWindow<T extends { arrivedAt: Date; endsAt: Date | null }>(stops: T[], from: Date, to: Date, now: Date): T[] {
  return stops.filter((stop) => stop.arrivedAt < to && (stop.endsAt ?? now) > from);
}

/** `minutes` is null when the gap is far longer than the trip: something else happened in it. */
export type Leg = { minutes: number | null; miles: number; by: "drive" | "walk" };

/** Getting from one stop to the next. Null when there's no gap worth a line. */
export function legBetween(a: TidyStop, b: TidyStop): Leg | null {
  if (!a.endsAt) return null;
  const minutes = Math.round((b.arrivedAt.getTime() - a.endsAt.getTime()) / MINUTE);
  const miles = driveMiles(a.spots.at(-1)!, b.spots[0]!);
  if (miles < 0.1) return null;
  const by = miles > 0.8 || minutes <= 3 ? "drive" : "walk";
  const usual = by === "drive" ? driveMinutes(a.spots.at(-1)!, b.spots[0]!) : miles * 20;
  return { minutes: minutes > 0 && minutes <= usual * 2 + 10 ? minutes : null, miles, by };
}

export type DaySummary = { places: number; outMinutes: number; miles: number; asks: number; sure: number };

export function summarizeDay(stops: DayStop[], from: Date, to: Date, now: Date): DaySummary {
  const out = stops.filter((stop) => stop.status !== "home");
  let miles = 0;
  for (let index = 1; index < stops.length; index += 1) miles += legBetween(stops[index - 1]!, stops[index]!)?.miles ?? 0;
  const asks = stops.filter((stop) => stop.status === "ask");
  return {
    places: out.length,
    outMinutes: out.reduce((sum, stop) => {
      const start = Math.max(stop.arrivedAt.getTime(), from.getTime());
      const end = Math.min((stop.endsAt ?? now).getTime(), to.getTime());
      return sum + Math.max(0, Math.round((end - start) / MINUTE));
    }, 0),
    miles: Math.round(miles * 10) / 10,
    asks: asks.length,
    sure: asks.filter((stop) => stop.guess.confidence !== "ask" && stop.guess.activity).length,
  };
}

/** Spots you've confirmed twice or more that aren't saved yet. */
export function worthSaving(memory: StopMemory[], places: SavedPlaceRecord[], declined: Set<string>): Array<StopMemory & { visits: number }> {
  const groups = new Map<string, StopMemory[]>();
  for (const item of memory) groups.set(item.name.toLowerCase(), [...(groups.get(item.name.toLowerCase()) ?? []), item]);
  return [...groups.entries()].flatMap(([key, items]) => {
    const latest = [...items].sort((a, b) => b.at.getTime() - a.at.getTime())[0]!;
    if (items.length < 2 || declined.has(key) || isHomePlace(latest.name)) return [];
    if (places.some((place) => place.name.toLowerCase() === key || metersBetween(place, latest) <= reach(place))) return [];
    return [{ ...latest, visits: items.length }];
  });
}

// ── Stops that log themselves ───────────────────────────────────────────────
// A stop Aucosto is sure or fairly sure about that nobody answered by the end
// of its day is logged as an estimate the next morning and listed in "Filled
// in for you" with Undo. A fairly sure one teaches nothing (it wasn't your
// answer), and real toss-ups stay unlogged.

/** How many finished days back the automatic log looks. */
export const AUTO_LOG_DAYS_BACK = 3;

/** A longer stay than this needs more than a likely name. */
const LIKELY_MAX_MINUTES = 3 * 60;

/** Finished, unanswered, and sure or fairly sure: logged without a tap. */
export function isAutoLoggable(stop: Pick<DayStop, "status" | "guess" | "endsAt" | "minutes">): boolean {
  if (stop.status !== "ask" || !stop.guess.activity || stop.endsAt === null) return false;
  if (stop.guess.confidence === "sure") return true;
  // Likely: a known kind of place, an ordinary length, and not a block that
  // merely happened to be planned for that hour.
  return (
    stop.guess.confidence === "likely" &&
    Boolean(stop.guess.name && stop.guess.activity.category) &&
    stop.guess.eventId === null &&
    stop.minutes <= LIKELY_MAX_MINUTES
  );
}

const localDayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * The finished local days still to go through, oldest first: every day after
 * `lastDay` (the newest day already done, "YYYY-MM-DD") up to yesterday, at
 * most AUTO_LOG_DAYS_BACK of them. Each is noon of its day.
 */
export function autoLogDays(lastDay: string | null, now: Date): Date[] {
  const days: Date[] = [];
  for (let back = AUTO_LOG_DAYS_BACK; back >= 1; back--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);
    if (lastDay && localDayKey(day) <= lastDay) continue;
    days.push(day);
  }
  return days;
}

export { localDayKey as stopDayKey };
