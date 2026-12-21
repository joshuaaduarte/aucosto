// Apartment finder (Home → Apartments): pure rules, no DB.
//
// What a place really costs a month (rent, pet rent, parking, utilities, plus
// the drive to work in gas and tolls), how many hours the drive takes, which
// must-haves it fails, what is still worth asking, and the dates that count
// back from the lease end. Tested in tests/apartments.test.ts.
//
// Storage is the event log (services/apartments.ts), newest event wins:
//   home.apartment_saved  refId = apartment id, meta = the whole apartment
//   home.apartment_rated  refId = apartment id, meta = { raterId, rating }
//   home.move_set         meta = the whole MovePlan

export const APARTMENT_SAVED_EVENT = "home.apartment_saved";
export const APARTMENT_RATED_EVENT = "home.apartment_rated";
export const MOVE_SET_EVENT = "home.move_set";

export const APARTMENT_STATUSES = ["looking", "contacted", "touring", "applied", "passed"] as const;
export type ApartmentStatus = (typeof APARTMENT_STATUSES)[number];
export const STATUS_LABEL: Record<ApartmentStatus, string> = {
  looking: "Looking",
  contacted: "Contacted",
  touring: "Touring",
  applied: "Applied",
  passed: "Ruled out",
};

export type YesNoAsk = "yes" | "no" | "unknown";
export const RATINGS = ["love", "maybe", "no"] as const;
export type Rating = (typeof RATINGS)[number];
export const RATING_LABEL: Record<Rating, string> = { love: "Love it", maybe: "Maybe", no: "No" };

export type ApartmentInput = {
  name: string;
  address: string;
  url: string;
  rentCents: number | null;
  petRentCents: number | null;
  parkingCents: number | null;
  utilitiesCents: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  dogs: YesNoAsk;
  office: YesNoAsk;
  /** Rush-hour minutes, one way, as typed in from Maps. */
  commuteMinutes: number | null;
  commuteMiles: number | null;
  /** Bridge toll for a round trip. */
  tollCents: number | null;
  /** ISO moment of the tour. */
  tourAt: string | null;
  status: ApartmentStatus;
  /** Where we live now: the row the others are compared with. */
  current: boolean;
  notes: string;
};

export type Apartment = ApartmentInput & { id: string; ratings: Record<string, Rating> };

export type MovePlan = {
  /** YYYY-MM-DD */
  leaseEndsOn: string | null;
  noticeDays: number;
  maxMonthlyCents: number | null;
  minBeds: number | null;
  maxCommuteMinutes: number | null;
  needsDogs: boolean;
  needsOffice: boolean;
  workAddress: string;
  workdaysPerMonth: number;
  /** Gas for one mile. */
  centsPerMile: number;
};

export const DEFAULT_MOVE_PLAN: MovePlan = {
  leaseEndsOn: null,
  noticeDays: 30,
  maxMonthlyCents: null,
  minBeds: null,
  maxCommuteMinutes: null,
  needsDogs: true,
  needsOffice: false,
  workAddress: "",
  workdaysPerMonth: 21,
  centsPerMile: 18,
};

export const EMPTY_APARTMENT: ApartmentInput = {
  name: "",
  address: "",
  url: "",
  rentCents: null,
  petRentCents: null,
  parkingCents: null,
  utilitiesCents: null,
  beds: null,
  baths: null,
  sqft: null,
  dogs: "unknown",
  office: "unknown",
  commuteMinutes: null,
  commuteMiles: null,
  tollCents: null,
  tourAt: null,
  status: "looking",
  current: false,
  notes: "",
};

type EventRow = { type: string; refId: string | null; meta: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Folds the event rows (oldest first) into today's list and plan. */
export function foldApartments(events: EventRow[]): { apartments: Apartment[]; plan: MovePlan } {
  const saved = new Map<string, ApartmentInput>();
  const ratings = new Map<string, Record<string, Rating>>();
  let plan = DEFAULT_MOVE_PLAN;
  for (const event of events) {
    if (!isRecord(event.meta)) continue;
    const meta = event.meta;
    if (event.type === MOVE_SET_EVENT) {
      plan = { ...DEFAULT_MOVE_PLAN, ...(meta as Partial<MovePlan>) };
    } else if (event.type === APARTMENT_SAVED_EVENT && event.refId) {
      if (meta.removed === true) saved.delete(event.refId);
      else saved.set(event.refId, { ...EMPTY_APARTMENT, ...(meta as Partial<ApartmentInput>) });
    } else if (event.type === APARTMENT_RATED_EVENT && event.refId && typeof meta.raterId === "string") {
      const mine = { ...(ratings.get(event.refId) ?? {}) };
      if (RATINGS.includes(meta.rating as Rating)) mine[meta.raterId] = meta.rating as Rating;
      else delete mine[meta.raterId];
      ratings.set(event.refId, mine);
    }
  }
  return {
    apartments: [...saved].map(([id, input]) => ({ ...input, id, ratings: ratings.get(id) ?? {} })),
    plan,
  };
}

export type ApartmentCost = {
  /** Rent + pet rent + parking + utilities; null until the rent is known. */
  housingCents: number | null;
  /** Gas + tolls for a month of workdays; null until miles are known. */
  commuteCents: number | null;
  commuteHours: number | null;
  /** Housing plus whatever of the commute is known; null until the rent is known. */
  totalCents: number | null;
};

export function apartmentCost(apartment: ApartmentInput, plan: MovePlan): ApartmentCost {
  const housingCents =
    apartment.rentCents === null
      ? null
      : apartment.rentCents +
        (apartment.petRentCents ?? 0) +
        (apartment.parkingCents ?? 0) +
        (apartment.utilitiesCents ?? 0);
  const days = plan.workdaysPerMonth;
  const commuteCents =
    apartment.commuteMiles === null && apartment.tollCents === null
      ? null
      : Math.round((apartment.commuteMiles ?? 0) * 2 * days * plan.centsPerMile) + (apartment.tollCents ?? 0) * days;
  return {
    housingCents,
    commuteCents,
    commuteHours:
      apartment.commuteMinutes === null ? null : Math.round((apartment.commuteMinutes * 2 * days) / 60),
    totalCents: housingCents === null ? null : housingCents + (commuteCents ?? 0),
  };
}

/** Must-haves it fails, and what is still unknown. */
export function apartmentFit(apartment: ApartmentInput, plan: MovePlan): { fails: string[]; ask: string[] } {
  const cost = apartmentCost(apartment, plan);
  const fails: string[] = [];
  const ask: string[] = [];

  if (apartment.rentCents === null) ask.push("Rent");
  if (plan.maxMonthlyCents !== null && cost.totalCents !== null && cost.totalCents > plan.maxMonthlyCents) {
    fails.push("Over your monthly limit");
  }
  if (plan.minBeds !== null) {
    if (apartment.beds === null) ask.push("Bedrooms");
    else if (apartment.beds < plan.minBeds) fails.push("Too few bedrooms");
  }
  if (plan.needsDogs) {
    if (apartment.dogs === "no") fails.push("No dogs");
    else if (apartment.dogs === "unknown") ask.push("Are dogs allowed?");
    else if (apartment.petRentCents === null) ask.push("Pet rent");
  }
  if (plan.needsOffice) {
    if (apartment.office === "no") fails.push("No office space");
    else if (apartment.office === "unknown") ask.push("Room for an office?");
  }
  if (apartment.commuteMinutes === null) ask.push("Rush-hour drive");
  else if (plan.maxCommuteMinutes !== null && apartment.commuteMinutes > plan.maxCommuteMinutes) {
    fails.push("Drive is too long");
  }
  if (apartment.commuteMiles === null) ask.push("Miles to work");
  if (apartment.parkingCents === null) ask.push("Parking cost");
  return { fails, ask };
}

export type ApartmentSort = "best" | "cost" | "drive";

const RATING_POINTS: Record<Rating, number> = { love: 2, maybe: 0, no: -3 };

/** Ruled-out places last; the place we live now is left out (it's the yardstick). */
export function sortApartments(apartments: Apartment[], plan: MovePlan, sort: ApartmentSort): Apartment[] {
  const out = (a: Apartment) => (a.status === "passed" ? 2 : apartmentFit(a, plan).fails.length > 0 ? 1 : 0);
  const points = (a: Apartment) => Object.values(a.ratings).reduce((sum, rating) => sum + RATING_POINTS[rating], 0);
  const total = (a: Apartment) => apartmentCost(a, plan).totalCents ?? Number.MAX_SAFE_INTEGER;
  const drive = (a: Apartment) => a.commuteMinutes ?? Number.MAX_SAFE_INTEGER;
  return apartments
    .filter((a) => !a.current)
    .sort(
      (a, b) =>
        out(a) - out(b) ||
        (sort === "best" ? points(b) - points(a) : 0) ||
        (sort === "drive" ? drive(a) - drive(b) : 0) ||
        total(a) - total(b) ||
        a.name.localeCompare(b.name),
    );
}

// ── Dates that count back from the lease end ─────────────────────────────

const DAY_MS = 86_400_000;

function localDay(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export type MoveStep = { key: string; title: string; dateLabel: string; days: number };

export function moveSteps(plan: MovePlan, now: Date): MoveStep[] {
  const end = plan.leaseEndsOn ? localDay(plan.leaseEndsOn) : null;
  if (!end) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return [
    { key: "tour", title: "Start touring", before: 60 },
    { key: "notice", title: "Give notice", before: plan.noticeDays },
    { key: "movers", title: "Book movers", before: 30 },
    { key: "utilities", title: "Move utilities and address", before: 14 },
    { key: "out", title: "Lease ends", before: 0 },
  ]
    .sort((a, b) => b.before - a.before)
    .map(({ key, title, before }) => {
      const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - before);
      return {
        key,
        title,
        dateLabel: date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
        days: Math.round((date.getTime() - today.getTime()) / DAY_MS),
      };
    });
}

/** Today's For you row: a tour today or tomorrow, else a move date this week. */
export function moveNudge(
  apartments: Apartment[],
  plan: MovePlan,
  now: Date,
): { title: string; detail: string } | null {
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2).getTime();
  const tour = apartments
    .filter((a) => a.tourAt && a.status !== "passed")
    .map((a) => ({ a, at: new Date(a.tourAt!) }))
    .filter(({ at }) => at.getTime() >= now.getTime() && at.getTime() < horizon)
    .sort((x, y) => x.at.getTime() - y.at.getTime())[0];
  if (tour) {
    const day = tour.at.getDate() === now.getDate() ? "today" : "tomorrow";
    const time = tour.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const ask = apartmentFit(tour.a, plan).ask.length;
    return {
      title: `Tour ${tour.a.name} ${day} at ${time}`,
      detail: ask > 0 ? `${ask} thing${ask === 1 ? "" : "s"} to ask` : "Apartments",
    };
  }
  const step = moveSteps(plan, now).find((s) => s.days >= 0 && s.days <= 7);
  if (!step) return null;
  return { title: step.title, detail: `The move · ${step.dateLabel}` };
}

// ── Reading a pasted listing ─────────────────────────────────────────────

const STREET =
  /\b\d{1,5}\s+(?:[A-Z0-9][\w'.-]*\s+){1,4}(?:St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Rd|Road|Ln|Lane|Way|Ct|Court|Pl|Place|Pkwy|Parkway|Ter|Terrace|Cir|Circle|Real)\b\.?(?:[ ,]+(?:#|Apt|Unit)\s*[\w-]+)?(?:,?[ \n]+[A-Z][A-Za-z .]+,\s*CA(?:\s+\d{5})?)?/;

const toNumber = (text: string) => Number(text.replace(/,/g, ""));

/** Best guess from a pasted listing. Only fields it found are returned. */
export function parseListing(text: string): Partial<ApartmentInput> {
  const found: Partial<ApartmentInput> = {};
  const url = text.match(/https?:\/\/[^\s<>"')]+/)?.[0];
  if (url) found.url = url;
  const body = text.replace(/https?:\/\/\S+/g, " ");

  // The first believable monthly amount; deposits and fees are skipped.
  for (const match of body.matchAll(/\$\s?(\d{1,2},\d{3}|\d{3,5})(?!\d)/g)) {
    const before = body.slice(Math.max(0, match.index - 25), match.index);
    const amount = toNumber(match[1]!);
    if (amount < 800 || /(?:deposit|fees?|special|save|off)\b[^$\n.]*$/i.test(before)) continue;
    found.rentCents = amount * 100;
    break;
  }

  const beds = body.match(/(\d)\s*(?:-\s*)?(?:bd|bds|br|bed|beds|bedroom|bedrooms)\b/i);
  if (beds) found.beds = Number(beds[1]);
  else if (/\bstudio\b/i.test(body)) found.beds = 0;
  const baths = body.match(/(\d(?:\.5)?)\s*(?:-\s*)?(?:ba|bath|baths|bathroom|bathrooms)\b/i);
  if (baths) found.baths = Number(baths[1]);
  const sqft = body.match(/(\d{1,2},\d{3}|\d{3,4})\s*(?:sq\.?\s*ft|sqft|ft2|square feet)/i);
  if (sqft) found.sqft = toNumber(sqft[1]!);

  const petRent = body.match(/pet rent[^$\n]{0,20}\$\s?(\d{2,3})\b/i) ?? body.match(/\$\s?(\d{2,3})(?:\/mo(?:nth)?)? pet rent/i);
  if (petRent) found.petRentCents = Number(petRent[1]) * 100;
  if (/\bno (?:dogs|pets)\b|\b(?:dogs|pets) (?:are )?not allowed\b|\bcats only\b/i.test(body)) found.dogs = "no";
  else if (/\bdogs? (?:are |is )?(?:ok|okay|allowed|welcome|friendly)\b|\bdog[- ]friendly\b|\bcats and dogs\b/i.test(body)) {
    found.dogs = "yes";
  }

  const address = body.match(STREET)?.[0]?.replace(/\s+/g, " ").trim();
  if (address) {
    found.address = address;
    found.name = address.split(",")[0]!;
  }
  return found;
}

/** Maps directions at rush hour are typed in by hand; this opens the drive. */
export function driveUrl(address: string, workAddress: string): string | null {
  if (!address.trim() || !workAddress.trim()) return null;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${encodeURIComponent(address)}&destination=${encodeURIComponent(workAddress)}`;
}
