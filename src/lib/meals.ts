// Meals, water and coffee: pure rules (no DB; tested in tests/meals.test.ts).
// Loader and writes: src/lib/meal-log.ts.
//
// Kept light on purpose (Josh wants to be fit "but not obsessive"): a meal is
// what it was plus three yes/no tags, never calories or portions. Everything
// lives in the event log. Each meal or drink has an id (the event's refId);
// the newest event for an id wins, so an edit is another log and a removal is
// a `health.log_removed` event. Time already logged as eating counts as a
// meal without asking (id "entry:<time entry id>").

export type MealKind = "breakfast" | "lunch" | "dinner" | "snack";
export type DrinkKind = "water" | "coffee";

export type MealTags = {
  /** null = not said (a bare "I just ate", or a meal read from a time entry). */
  protein: boolean | null;
  /** Fruit or veg. */
  plants: boolean | null;
  /** Ate out or ordered in, rather than home-made. */
  out: boolean | null;
};

export type Meal = MealTags & {
  id: string;
  at: Date;
  kind: MealKind;
  /** What it was, in a few words; null for a bare "I just ate". */
  text: string | null;
  /** logged = typed or told; time = read from an eating entry in Time. */
  source: "logged" | "time";
};

export type Drink = { id: string; at: Date; kind: DrinkKind };

export const MEAL_TEXT_MAX = 120;

export const MEAL_LABELS: Record<MealKind, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

export function isMealKind(value: unknown): value is MealKind {
  return typeof value === "string" && value in MEAL_LABELS;
}

/** The meal that fits a clock time. Breakfast runs from the 4 AM starts to 10:30. */
export function mealKindAt(at: Date): MealKind {
  const minutes = at.getHours() * 60 + at.getMinutes();
  if (minutes >= 4 * 60 && minutes < 10 * 60 + 30) return "breakfast";
  if (minutes >= 10 * 60 + 30 && minutes < 15 * 60) return "lunch";
  if (minutes >= 17 * 60 && minutes < 21 * 60 + 30) return "dinner";
  return "snack";
}

const PROTEIN =
  /\b(eggs?|omelett?e|chicken|turkey|beef|steak|burger|pork|ham|bacon|sausage|carnitas|fish|salmon|tuna|shrimp|cod|sushi|poke|tofu|tempeh|beans?|lentils?|yogh?urt|cottage cheese|protein|jerky|ribs|brisket|meatballs?|lamb|gyro|chili)\b/i;
const PLANTS =
  /\b(salad|veg|veggies?|vegetables?|broccoli|spinach|kale|carrots?|peppers?|tomato(es)?|cucumber|avocado|guac(amole)?|fruit|apples?|bananas?|berries|blueberries|strawberries|oranges?|grapes|mango|smoothie|greens|asparagus|zucchini|cauliflower|stir.?fry|beans?|lentils?)\b/i;
const OUT =
  /\b(takeout|take-out|delivery|doordash|uber eats|restaurant|drive.?thru|chipotle|mcdonald'?s|in-n-out|chick-fil-a|panera|subway|starbucks|cafeteria)\b/i;

/** What the words suggest, to tick the tags before you do. Only ever a yes; a miss stays off. */
export function guessMealTags(text: string): { protein: boolean; plants: boolean; out: boolean } {
  return { protein: PROTEIN.test(text), plants: PLANTS.test(text), out: OUT.test(text) };
}

export function cleanMealText(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").replace(/\s+/g, " ").trim().slice(0, MEAL_TEXT_MAX).trim();
  return trimmed || null;
}

// ── Reading the event log ───────────────────────────────────────────────────

export type LogEvent = { id: string; at: Date; refId: string | null; meta: unknown };

/** Events logged before meals had ids are named after their event. */
const eventLogId = (event: LogEvent) => event.refId ?? `event:${event.id}`;

function eventTime(event: LogEvent): Date {
  const raw = (event.meta as { at?: unknown } | null)?.at;
  const at = typeof raw === "string" ? new Date(raw) : event.at;
  return Number.isNaN(at.getTime()) ? event.at : at;
}

/** The newest event per id, leaving out ids whose newest event is a removal. */
function newestPerId(logged: LogEvent[], removed: LogEvent[]): Map<string, LogEvent> {
  const newest = new Map<string, { event: LogEvent; gone: boolean }>();
  const consider = (event: LogEvent, gone: boolean) => {
    const id = eventLogId(event);
    const current = newest.get(id);
    if (!current || event.at > current.event.at) newest.set(id, { event, gone });
  };
  for (const event of logged) consider(event, false);
  for (const event of removed) consider(event, true);
  const out = new Map<string, LogEvent>();
  for (const [id, { event, gone }] of newest) if (!gone) out.set(id, event);
  return out;
}

const boolOrNull = (value: unknown) => (typeof value === "boolean" ? value : null);

export function readMeals(logged: LogEvent[], removed: LogEvent[]): Meal[] {
  return [...newestPerId(logged, removed)].map(([id, event]) => {
    const meta = (event.meta ?? {}) as Record<string, unknown>;
    const at = eventTime(event);
    return {
      id,
      at,
      kind: isMealKind(meta.meal) ? meta.meal : mealKindAt(at),
      text: typeof meta.text === "string" ? cleanMealText(meta.text) : null,
      protein: boolOrNull(meta.protein),
      plants: boolOrNull(meta.plants),
      out: boolOrNull(meta.out),
      source: "logged" as const,
    };
  });
}

export function readDrinks(logged: LogEvent[], removed: LogEvent[]): Drink[] {
  const drinks: Drink[] = [];
  for (const [id, event] of newestPerId(logged, removed)) {
    const kind = (event.meta as { drink?: unknown } | null)?.drink;
    if (kind === "water" || kind === "coffee") drinks.push({ id, at: eventTime(event), kind });
  }
  return drinks.sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ── Meals from time entries ─────────────────────────────────────────────────

export type EatingEntry = {
  id: string;
  label: string;
  category: string | null;
  startedAt: Date;
  endedAt: Date | null;
};

const NAMED_MEAL = /\b(breakfast|brunch|lunch|dinner|supper|snack)\b/i;
const NOT_A_MEAL = /\b(coffee|groceries|grocery|cook|cooking|dishes|meal prep|prep)\b/i;
/** A name that says no more than "food": nothing worth keeping as what it was. */
const BARE = /^(eat|eating|ate|food|meal|breakfast|brunch|lunch|dinner|supper|snack|lunch break)$/i;

export const ENTRY_MEAL_PREFIX = "entry:";

/** A finished entry filed under Eating, or named after a meal, is a meal. */
export function mealFromEntry(entry: EatingEntry): Meal | null {
  if (!entry.endedAt) return null;
  const label = entry.label.trim();
  const eating = (entry.category ?? "").trim().toLowerCase() === "eating";
  const named = NAMED_MEAL.exec(label)?.[1]?.toLowerCase() ?? null;
  if (NOT_A_MEAL.test(label)) return null;
  if (!eating && !(named && new RegExp(`^${named}\\b`, "i").test(label))) return null;
  const minutes = (entry.endedAt.getTime() - entry.startedAt.getTime()) / 60_000;
  if (minutes < 3 || minutes > 4 * 60) return null;
  const kind: MealKind =
    named === "brunch" ? "breakfast" : named === "supper" ? "dinner" : isMealKind(named) ? named : mealKindAt(entry.startedAt);
  const atPlace = /\bat (?!home\b|work\b)\S/i.test(label);
  return {
    id: `${ENTRY_MEAL_PREFIX}${entry.id}`,
    at: entry.startedAt,
    kind,
    text: BARE.test(label) ? null : cleanMealText(label),
    protein: null,
    plants: null,
    out: atPlace || OUT.test(label) ? true : null,
    source: "time",
  };
}

const BEFORE_ENTRY_MS = 30 * 60_000;
const AFTER_ENTRY_MS = 60 * 60_000;

/**
 * Logged meals plus the eating entries they don't already cover: a meal
 * logged from half an hour before an entry to an hour after it is that same
 * meal. `removedIds` holds entry meals the person took off the list.
 */
export function mergeMeals(input: { logged: Meal[]; entries: EatingEntry[]; removedIds: Set<string> }): Meal[] {
  const meals = [...input.logged];
  const loggedIds = new Set(meals.map((meal) => meal.id));
  for (const entry of input.entries) {
    const meal = mealFromEntry(entry);
    if (!meal || loggedIds.has(meal.id) || input.removedIds.has(meal.id)) continue;
    const from = entry.startedAt.getTime() - BEFORE_ENTRY_MS;
    const to = (entry.endedAt ?? entry.startedAt).getTime() + AFTER_ENTRY_MS;
    if (input.logged.some((other) => other.at.getTime() >= from && other.at.getTime() <= to)) continue;
    meals.push(meal);
  }
  return meals.sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ── One-tap repeats ─────────────────────────────────────────────────────────

export type UsualMeal = { text: string; protein: boolean; plants: boolean; out: boolean; times: number };

/** How far back repeats are looked for. */
export const USUAL_MEAL_DAYS = 45;

/**
 * Meals worth a button: ones you typed before, the ones that fit this time of
 * day first, then the most often eaten, then the newest.
 */
export function usualMeals(meals: Meal[], now: Date, limit = 6): UsualMeal[] {
  const kind = mealKindAt(now);
  const byText = new Map<string, { meal: Meal; times: number; fits: number }>();
  for (const meal of [...meals].sort((a, b) => b.at.getTime() - a.at.getTime())) {
    if (meal.source !== "logged" || !meal.text) continue;
    const key = meal.text.toLowerCase();
    const known = byText.get(key);
    const fits = meal.kind === kind ? 1 : 0;
    if (known) {
      known.times += 1;
      known.fits += fits;
    } else {
      byText.set(key, { meal, times: 1, fits });
    }
  }
  return [...byText.values()]
    .sort(
      (a, b) =>
        Number(b.fits > 0) - Number(a.fits > 0) || b.times - a.times || b.meal.at.getTime() - a.meal.at.getTime(),
    )
    .slice(0, limit)
    .map(({ meal, times }) => ({
      text: meal.text!,
      protein: meal.protein ?? false,
      plants: meal.plants ?? false,
      out: meal.out ?? false,
      times,
    }));
}

// ── The window's numbers ────────────────────────────────────────────────────

export type TagCount = { yes: number; known: number };

export type MealSummary = {
  meals: number;
  /** Days in the window with at least one meal. */
  days: number;
  perDay: number | null;
  protein: TagCount;
  plants: TagCount;
  out: TagCount;
  /** Average time of the day's last meal, minutes after midnight; past days only. */
  lastMeal: number | null;
};

const dayKeyOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Snacks don't make a day's meal count, but they do count as eating last. */
export function summarizeMeals(meals: Meal[], keys: string[], todayKey: string): MealSummary {
  const window = new Set(keys);
  const inside = meals.filter((meal) => window.has(dayKeyOf(meal.at)));
  const count = (tag: keyof MealTags): TagCount => ({
    yes: inside.filter((meal) => meal[tag] === true).length,
    known: inside.filter((meal) => meal[tag] !== null).length,
  });
  const byDay = new Map<string, Meal[]>();
  for (const meal of inside) {
    const key = dayKeyOf(meal.at);
    byDay.set(key, [...(byDay.get(key) ?? []), meal]);
  }
  const past = [...byDay].filter(([key]) => key < todayKey).map(([, list]) => list);
  const lasts = past.map((list) =>
    Math.max(...list.map((meal) => meal.at.getHours() * 60 + meal.at.getMinutes())),
  );
  return {
    meals: inside.length,
    days: byDay.size,
    perDay: past.length > 0 ? past.reduce((sum, list) => sum + list.length, 0) / past.length : null,
    protein: count("protein"),
    plants: count("plants"),
    out: count("out"),
    lastMeal: lasts.length > 0 ? Math.round(lasts.reduce((sum, value) => sum + value, 0) / lasts.length) : null,
  };
}

/** "Protein, veg or fruit, ate out", or null when nothing was ticked. */
export function mealTagLine(meal: MealTags): string | null {
  const parts = [
    meal.protein ? "protein" : null,
    meal.plants ? "veg or fruit" : null,
    meal.out ? "ate out" : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const line = parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** "Lunch: burrito bowl" / "Lunch". */
export function mealTitle(meal: Pick<Meal, "kind" | "text">): string {
  if (!meal.text) return MEAL_LABELS[meal.kind];
  if (new RegExp(`^${meal.kind}\\b`, "i").test(meal.text)) return meal.text;
  return `${MEAL_LABELS[meal.kind]}: ${meal.text}`;
}

/**
 * A typed "HH:MM" as a moment: today, or yesterday when that time hasn't come
 * yet (last night's dinner logged over breakfast). Null when it isn't a time.
 */
export function mealTimeFromClock(clock: string, now: Date): Date | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
  if (at.getTime() > now.getTime() + 60_000) at.setDate(at.getDate() - 1);
  return at;
}
