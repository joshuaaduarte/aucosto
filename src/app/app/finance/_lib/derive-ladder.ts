// Money's rows → the ladder's inputs. The rules are in src/lib/finance-ladder.ts.

import type { FinanceAccount, FinanceAccountPlan, FinanceGoal } from "@/generated/prisma/client";
import { buildLadder, type LadderAnswers, type LadderView } from "@/lib/finance-ladder";
import type { MoneyMap } from "@/lib/finance-money-map";

export function deriveLadder(input: {
  answers: LadderAnswers | null;
  accounts: FinanceAccount[];
  plans: FinanceAccountPlan[];
  goals: FinanceGoal[];
  moneyMap: MoneyMap;
  mustPayEstimateCents: number;
  names: string[];
  now: Date;
}): LadderView {
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const rateById = new Map(input.plans.map((p) => [p.financeAccountId, p.annualGrowthBps]));
  return buildLadder({
    answers: input.answers,
    people: input.names,
    cash: input.moneyMap.cash.map((a) => ({
      kind: a.kind,
      cents: a.cents,
      balanceUpdatedAt: accountById.get(a.id)!.balanceUpdatedAt,
    })),
    cards: input.accounts.filter((a) => a.kind === "credit_card"),
    cardsOwedCents: input.moneyMap.spokenFor.find((p) => p.key === "cards")?.cents ?? 0,
    loans: input.accounts
      .filter((a) => a.kind === "loan")
      .map((a) => ({ name: a.name, owedCents: Math.abs(a.currentBalanceCents), rateBps: rateById.get(a.id) ?? 0 })),
    pots: input.goals,
    mustPayEstimateCents: input.mustPayEstimateCents,
    now: input.now,
  });
}
