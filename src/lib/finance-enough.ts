// "Enough": two numbers that turn a vague money goal into one you can see.
//
// - The floor: what security costs. A home down payment, plus enough
//   invested that ~4% a year covers yearly spending and family support
//   (25 times the yearly total, the usual rule of thumb). Past it, money
//   worry is optional. That rule was worked out for 30 years; money that has
//   to last 40 needs about 29 times, so the floor shows both.
// - The runway: a year of the startup without salaries from a job:
//   12 months of each founder's needs plus the company's running costs.
//   The quit condition, as a number.
//
// Both are compared with today's net worth. A big ambition (the ceiling) is
// a different question: these only say when the floor is covered.
// Stored as one "finance.enough_set" event (newest wins); pure and tested.

export const ENOUGH_SET_EVENT = "finance.enough_set";
export const SPEND_MULTIPLE = 25;
/** Money that has to last 40 years: a 3.5% first year (Morningstar), so 1 / 0.035. */
export const LONG_SPEND_MULTIPLE = 29;

export type EnoughInputs = {
  downPaymentCents: number;
  yearlySpendCents: number;
  familySupportYearlyCents: number;
  founderMonthlyCents: number;
  partnerMonthlyCents: number;
  companyMonthlyCents: number;
};

export const ENOUGH_FIELDS = [
  "downPaymentCents",
  "yearlySpendCents",
  "familySupportYearlyCents",
  "founderMonthlyCents",
  "partnerMonthlyCents",
  "companyMonthlyCents",
] as const satisfies readonly (keyof EnoughInputs)[];

const MAX_CENTS = 1_000_000_000_00; // $1B: anything bigger is a typo

function cents(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_CENTS
    ? Math.round(value)
    : 0;
}

/** Read a saved event's meta back; null when nothing usable was saved. */
export function parseEnough(meta: unknown): EnoughInputs | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const record = meta as Record<string, unknown>;
  const inputs = Object.fromEntries(ENOUGH_FIELDS.map((key) => [key, cents(record[key])])) as EnoughInputs;
  return ENOUGH_FIELDS.some((key) => inputs[key] > 0) ? inputs : null;
}

export type EnoughView = {
  floorCents: number;
  /** The same floor if the invested part has to last about 40 years; null with no yearly cost. */
  longFloorCents: number | null;
  runwayCents: number;
  netWorthCents: number;
  /** 0..1 */
  floorShare: number;
  runwayShare: number;
  floorLine: string;
  runwayLine: string;
};

function usd(c: number): string {
  const dollars = c / 100;
  if (Math.abs(dollars) >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(dollars >= 10_000_000 ? 0 : 1)}M`;
  if (Math.abs(dollars) >= 10_000) return `$${Math.round(dollars / 1000)}k`;
  return `$${Math.round(dollars).toLocaleString("en-US")}`;
}

export function enoughView(inputs: EnoughInputs, netWorthCents: number): EnoughView {
  const yearlyCents = inputs.yearlySpendCents + inputs.familySupportYearlyCents;
  const floorCents = inputs.downPaymentCents + SPEND_MULTIPLE * yearlyCents;
  const runwayCents = 12 * (inputs.founderMonthlyCents + inputs.partnerMonthlyCents + inputs.companyMonthlyCents);
  const have = Math.max(0, netWorthCents);
  const share = (target: number) => (target > 0 ? Math.min(1, have / target) : 0);
  const line = (target: number, done: string, what: string) => {
    if (target <= 0) return `Fill in the numbers to see ${what}.`;
    if (have >= target) return done;
    return `${usd(target - have)} to go (${Math.round(share(target) * 100)}% there).`;
  };
  return {
    floorCents,
    longFloorCents: yearlyCents > 0 ? inputs.downPaymentCents + LONG_SPEND_MULTIPLE * yearlyCents : null,
    runwayCents,
    netWorthCents,
    floorShare: share(floorCents),
    runwayShare: share(runwayCents),
    floorLine: line(floorCents, "Covered. Money worry is optional from here.", "your floor"),
    runwayLine: line(runwayCents, "A year of runway is covered by what you have.", "the runway"),
  };
}

export function formatEnoughCents(c: number): string {
  return usd(c);
}

/** "$150k", "1.2M", "4,500" → cents. Blank → 0, nonsense → null. */
export function parseEnoughAmount(raw: string): number | null {
  const text = raw.replace(/[$,\s]/g, "").toLowerCase();
  if (!text) return 0;
  const match = /^(\d+(?:\.\d+)?)([km])?$/.exec(text);
  if (!match) return null;
  const scale = match[2] === "m" ? 1_000_000 : match[2] === "k" ? 1_000 : 1;
  const c = Math.round(Number(match[1]) * scale * 100);
  return c <= MAX_CENTS ? c : null;
}

/** Cents → the plain dollar text a form field starts with. */
export function enoughFieldText(c: number): string {
  return c > 0 ? String(Math.round(c / 100)) : "";
}
