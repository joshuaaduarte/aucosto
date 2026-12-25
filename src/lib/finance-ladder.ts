// The money ladder: where the next dollar should go. Eight rungs in the order
// most planners agree on (guaranteed returns, then safety, then tax breaks,
// then flexible money). Two rungs are worked out from balances (cushion,
// emergency fund); the rest are things the app can't see, so they are asked
// once and saved as one "finance.ladder_set" event (newest wins).
// A rung nobody has answered is never assumed done: it is the next step.
// Pure; tested in tests/finance-ladder.test.ts.

export const LADDER_SET_EVENT = "finance.ladder_set";
export const EMERGENCY_MONTHS = 6;
/** Debt at or above this yearly rate beats investing (8%, in basis points). */
export const HIGH_INTEREST_BPS = 800;
/** Balances this old get an "as of" line. */
export const LADDER_STALE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CENTS = 1_000_000_000_00;
const MAX_PEOPLE = 4;

// ── Yearly limits ────────────────────────────────────────────────────────
// Under age 50 (55 for the HSA), so no catch-up amounts. The IRS sets the HSA
// in May and the rest in November: add a row each November.
// 2026: Notice 2025-67, Rev. Proc. 2025-19. 2027: Notice 2026-66, Rev. Proc. 2026-24.

export type YearLimits = {
  k401Cents: number;
  iraCents: number;
  hsaSelfCents: number;
  hsaFamilyCents: number;
  /** Joint income where a direct Roth IRA starts to shrink, and where it ends. */
  rothJointFromCents: number;
  rothJointToCents: number;
};

export const LIMITS: Record<number, YearLimits> = {
  2026: {
    k401Cents: 24_500_00,
    iraCents: 7_500_00,
    hsaSelfCents: 4_400_00,
    hsaFamilyCents: 8_750_00,
    rothJointFromCents: 242_000_00,
    rothJointToCents: 252_000_00,
  },
  2027: {
    k401Cents: 25_500_00,
    iraCents: 7_500_00,
    hsaSelfCents: 4_500_00,
    hsaFamilyCents: 9_000_00,
    rothJointFromCents: 250_000_00,
    rothJointToCents: 260_000_00,
  },
};

/** This year's limits, or the newest known ones with the year they're from. */
export function limitsFor(year: number): { year: number; limits: YearLimits } {
  const years = Object.keys(LIMITS).map(Number).sort((a, b) => a - b);
  const known = years.filter((y) => y <= year).at(-1) ?? years[0]!;
  return { year: known, limits: LIMITS[known]! };
}

// ── Answers ──────────────────────────────────────────────────────────────

/** done = nothing left to do; todo = not yet; none = doesn't apply; null = not answered. */
export type LadderAnswer = "done" | "todo" | "none" | null;

export type LadderPerson = {
  name: string;
  /** Getting the whole employer match. */
  match: LadderAnswer;
  /** Roth IRA filled for the year. */
  roth: LadderAnswer;
  /** 401(k) at the yearly maximum. */
  k401: LadderAnswer;
};

export type LadderAnswers = {
  /** The year the yearly answers (HSA, Roth IRA, 401(k) max) are about. */
  year: number;
  /** Typed must-pay costs a month; 0 = use the estimate. */
  mustPayCents: number;
  /** done = every card paid in full and no other debt above ~8%. */
  debt: LadderAnswer;
  debtCents: number;
  /** none = nobody has a high-deductible plan. */
  hsa: LadderAnswer;
  people: LadderPerson[];
};

function answer(value: unknown): LadderAnswer {
  return value === "done" || value === "todo" || value === "none" ? value : null;
}

function cents(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_CENTS ? Math.round(value) : 0;
}

/** Read a saved event's meta back; null when it isn't a ladder. */
export function parseLadder(meta: unknown): LadderAnswers | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const m = meta as Record<string, unknown>;
  if (typeof m.year !== "number" || !Array.isArray(m.people)) return null;
  const people = m.people
    .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === "object")
    .map((p) => ({
      name: typeof p.name === "string" ? p.name.trim().slice(0, 40) : "",
      match: answer(p.match),
      roth: answer(p.roth),
      k401: answer(p.k401),
    }))
    .filter((p) => p.name)
    .slice(0, MAX_PEOPLE);
  return {
    year: m.year,
    mustPayCents: cents(m.mustPayCents),
    debt: answer(m.debt),
    debtCents: cents(m.debtCents),
    hsa: answer(m.hsa),
    people,
  };
}

/** A new year opens new room: last year's "filled" answers become "not yet". */
export function answersForYear(answers: LadderAnswers, year: number): LadderAnswers {
  if (answers.year >= year) return answers;
  const reopen = (a: LadderAnswer): LadderAnswer => (a === "done" ? "todo" : a);
  return {
    ...answers,
    year,
    hsa: reopen(answers.hsa),
    people: answers.people.map((p) => ({ ...p, roth: reopen(p.roth), k401: reopen(p.k401) })),
  };
}

export function blankAnswers(names: string[], year: number): LadderAnswers {
  return {
    year,
    mustPayCents: 0,
    debt: null,
    debtCents: 0,
    hsa: null,
    people: names.slice(0, MAX_PEOPLE).map((name) => ({ name, match: null, roth: null, k401: null })),
  };
}

// ── The ladder ───────────────────────────────────────────────────────────

export type RungId = "cushion" | "match" | "debt" | "emergency" | "hsa" | "roth" | "k401" | "invest";
/** ask = the app can't tell until someone answers or adds a number. */
export type RungStatus = "done" | "todo" | "ask" | "skip";

export type Rung = {
  id: RungId;
  step: number;
  title: string;
  status: RungStatus;
  /** Where it stands, or what's missing. */
  line: string;
  /** Extra rule or date worth knowing; shown on the current rung. */
  note: string | null;
  progress: { haveCents: number; targetCents: number } | null;
  /** The rung is worked out from balances, so it is only as fresh as they are. */
  fromBalances: boolean;
};

export type LadderInput = {
  answers: LadderAnswers | null;
  /** Names to ask about until someone has answered. */
  people: string[];
  /** Cash accounts, balances moved by entries since (from the money map). */
  cash: Array<{ kind: string; cents: number; balanceUpdatedAt: Date }>;
  cards: Array<{ balanceUpdatedAt: Date }>;
  cardsOwedCents: number;
  /** Loans with the yearly rate typed for the projection. */
  loans: Array<{ name: string; owedCents: number; rateBps: number }>;
  pots: Array<{ category: string; status: string; currentAmountCents: number; targetAmountCents: number }>;
  /** Bills plus typical groceries, transport and other needs. */
  mustPayEstimateCents: number;
  now: Date;
};

export type LadderView = {
  rungs: Rung[];
  current: Rung;
  headline: string;
  /** The Overview's one line. */
  shortLine: string;
  mustPayCents: number;
  mustPayEstimated: boolean;
  emergencyTargetCents: number;
  /** Oldest balance the ladder leans on, when it is too old to trust. */
  balancesAsOf: Date | null;
  answers: LadderAnswers;
  answered: boolean;
};

function usd(c: number): string {
  return `$${Math.round(c / 100).toLocaleString("en-US")}`;
}

function nameList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function perPerson(
  people: LadderPerson[],
  key: "match" | "roth" | "k401",
  words: { todo: string; ask: string; done: string; none: string },
): Pick<Rung, "status" | "line"> {
  const who = (a: LadderAnswer) => people.filter((p) => p[key] === a).map((p) => p.name);
  const todo = who("todo");
  const ask = who(null);
  if (todo.length) {
    return { status: "todo", line: `${words.todo}: ${nameList(todo)}.${ask.length ? ` Not answered: ${nameList(ask)}.` : ""}` };
  }
  if (ask.length || !people.length) return { status: "ask", line: words.ask };
  return who("done").length ? { status: "done", line: words.done } : { status: "skip", line: words.none };
}

export function buildLadder(input: LadderInput): LadderView {
  const { now } = input;
  const year = now.getFullYear();
  const answers = input.answers ? answersForYear(input.answers, year) : blankAnswers(input.people, year);
  const { limits, year: limitYear } = limitsFor(year);
  const inYear = limitYear === year ? `in ${year}` : `(${limitYear} limit, check for a newer one)`;

  const mustPayCents = answers.mustPayCents || Math.max(0, input.mustPayEstimateCents);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const savingsAccounts = input.cash.filter((a) => a.kind === "savings");
  const savingsCents = sum(savingsAccounts.map((a) => a.cents));
  const spendableCents = sum(input.cash.filter((a) => a.kind !== "savings").map((a) => a.cents));
  const emergencyPots = input.pots.filter((p) => p.category === "emergency_fund");
  const otherPotsCents = sum(
    input.pots.filter((p) => p.category !== "emergency_fund" && p.status === "active").map((p) => Math.max(0, p.currentAmountCents)),
  );
  const emergencyPotCents = sum(emergencyPots.map((p) => Math.max(0, p.currentAmountCents)));

  // Pots sit in savings, or in checking until there is a savings account
  // (same rule as the money map). What's owed on cards leaves checking next.
  const potsInChecking = savingsAccounts.length ? 0 : otherPotsCents + emergencyPotCents;
  const cushionCents = Math.max(0, spendableCents - input.cardsOwedCents - potsInChecking);
  const emergencyCents = emergencyPots.length
    ? Math.min(emergencyPotCents, Math.max(0, savingsAccounts.length ? savingsCents : spendableCents))
    : Math.max(0, savingsCents - otherPotsCents);
  const emergencyTargetCents = sum(emergencyPots.map((p) => p.targetAmountCents)) || mustPayCents * EMERGENCY_MONTHS;

  const fund = (have: number, target: number): Pick<Rung, "status" | "line" | "progress"> => {
    if (!input.cash.length) return { status: "ask", line: "Add your checking and savings accounts to see this.", progress: null };
    if (target <= 0) return { status: "ask", line: "Add your must-pay costs a month to see this.", progress: null };
    return {
      status: have >= target ? "done" : "todo",
      line: have >= target ? `${usd(have)}, past the ${usd(target)} target.` : `${usd(have)} of ${usd(target)}. ${usd(target - have)} to go.`,
      progress: { haveCents: have, targetCents: target },
    };
  };

  const highLoans = input.loans.filter((l) => l.rateBps >= HIGH_INTEREST_BPS && l.owedCents > 0);
  const debt = ((): Pick<Rung, "status" | "line"> => {
    if (highLoans.length) {
      const extra = answers.debt === "todo" ? answers.debtCents : 0;
      const owed = sum(highLoans.map((l) => l.owedCents)) + extra;
      return { status: "todo", line: `${usd(owed)} to pay off: ${nameList([...highLoans.map((l) => l.name), ...(extra ? ["cards"] : [])])}.` };
    }
    if (answers.debt === "todo") {
      return { status: "todo", line: answers.debtCents ? `${usd(answers.debtCents)} to pay off.` : "A balance to pay off." };
    }
    return answers.debt === null
      ? { status: "ask", line: "Is every card paid in full each month, with no other debt above about 8%?" }
      : { status: "done", line: "Cards paid in full, no expensive debt." };
  })();

  const hsa: Pick<Rung, "status" | "line"> =
    answers.hsa === null
      ? { status: "ask", line: "Is either of you on a high-deductible health plan?" }
      : answers.hsa === "none"
        ? { status: "skip", line: "Nobody is on a high-deductible health plan." }
        : answers.hsa === "done"
          ? { status: "done", line: `Full for ${year}.` }
          : { status: "todo", line: `Up to ${usd(limits.hsaFamilyCents)} for a family plan or ${usd(limits.hsaSelfCents)} for one person ${inYear}.` };

  const month = now.getMonth();
  const lastYear = LIMITS[year - 1];
  const nextYear = LIMITS[year + 1];
  // Last year's IRA stays open until the April tax deadline.
  const iraWindow =
    lastYear && (month < 3 || (month === 3 && now.getDate() <= 15))
      ? ` You can still add up to ${usd(lastYear.iraCents)} each for ${year - 1} until the April tax deadline.`
      : "";

  const rungs: Rung[] = [
    {
      id: "cushion",
      title: "Starter cushion",
      ...fund(cushionCents, mustPayCents),
      note: "One month of must-pay costs in checking, after what you owe on cards.",
      fromBalances: true,
    },
    {
      id: "match",
      title: "Full 401(k) match",
      ...perPerson(answers.people, "match", {
        todo: "Not at the full match yet",
        ask: "Is everyone putting in enough to get the whole employer match?",
        done: "Everyone gets the whole match.",
        none: "No employer match on offer.",
      }),
      note: "The match is free money, so keep it running while you do every later step. Check it again when a job changes.",
      progress: null,
      fromBalances: false,
    },
    {
      id: "debt",
      title: "Expensive debt",
      ...debt,
      note: "Card balances you carry, or any loan above about 8%. Paying it off is a sure return.",
      progress: null,
      fromBalances: highLoans.length > 0,
    },
    {
      id: "emergency",
      title: "Emergency fund",
      ...fund(emergencyCents, emergencyTargetCents),
      note: `${EMERGENCY_MONTHS} months of must-pay costs in high-yield savings. Keep the 401(k) match running while you build it.`,
      fromBalances: true,
    },
    {
      id: "hsa",
      title: "Health savings account (HSA)",
      ...hsa,
      note: "Money your employer adds counts toward the limit.",
      progress: null,
      fromBalances: false,
    },
    {
      id: "roth",
      title: "Roth IRA for each of you",
      ...perPerson(answers.people, "roth", {
        todo: `Up to ${usd(limits.iraCents)} each ${inYear}. Not full yet`,
        ask: `Are your Roth IRAs full for ${year}? Up to ${usd(limits.iraCents)} each.`,
        done: `Full for ${year}.`,
        none: "Not using Roth IRAs.",
      }),
      note: `Filing jointly, the direct route shrinks above ${usd(limits.rothJointFromCents)} of income and ends at ${usd(limits.rothJointToCents)} ${inYear}. Past that, look up the backdoor Roth.${iraWindow}`,
      progress: null,
      fromBalances: false,
    },
    {
      id: "k401",
      title: "Max out the 401(k)s",
      ...perPerson(answers.people, "k401", {
        todo: `Up to ${usd(limits.k401Cents)} each ${inYear}. Not there yet`,
        ask: `Is each 401(k) at the ${usd(limits.k401Cents)} maximum for ${year}?`,
        done: `At the maximum for ${year}.`,
        none: "No 401(k) to raise.",
      }),
      note:
        month >= 10 && nextYear
          ? `The limit is ${usd(nextYear.k401Cents)} in ${year + 1}, so set the new rate in January.`
          : "Raising the rate 1% with every raise gets you there without feeling it.",
      progress: null,
      fromBalances: false,
    },
    {
      id: "invest",
      title: "Brokerage, house and other goals",
      status: "todo" as const,
      line: "Everything past the steps above goes here.",
      note: "Money you'll need within about five years, like a down payment, belongs in savings, not stocks.",
      progress: null,
      fromBalances: false,
    },
  ].map((r, i) => ({ ...r, id: r.id as RungId, step: i + 1 }));

  // The last rung never finishes, so there is always a current one.
  const current = rungs.find((r) => r.status === "todo" || r.status === "ask")!;
  const toGo = current.progress ? current.progress.targetCents - current.progress.haveCents : 0;
  const asking = current.status === "ask";

  const used = [...input.cash, ...input.cards].map((a) => a.balanceUpdatedAt.getTime());
  const oldest = used.length ? new Date(Math.min(...used)) : null;
  return {
    rungs,
    current,
    headline: asking ? `First, check step ${current.step}: ${current.title}` : `Next dollar: ${current.title}`,
    shortLine: asking
      ? `Step ${current.step} needs an answer: ${current.title}`
      : toGo > 0
        ? `${current.title}, ${usd(toGo)} to go`
        : current.title,
    mustPayCents,
    mustPayEstimated: !answers.mustPayCents,
    emergencyTargetCents,
    balancesAsOf: oldest && now.getTime() - oldest.getTime() >= LADDER_STALE_DAYS * DAY_MS ? oldest : null,
    answers,
    answered: input.answers !== null,
  };
}
