import Link from "@/components/app-link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTellerConnectConfig } from "@/lib/teller";
import {
  countTransactions,
  getMoneyDateDone,
  listAccountPlans,
  listAccounts,
  listBalanceSnapshots,
  listBills,
  listBudgets,
  listGoals,
  listImportBatches,
  listLinkedConnections,
  listPaychecks,
  listShopRules,
  listStatementChecks,
  listTransactions,
  hasShortcutKey,
  listOpenPurchaseSuggestions,
} from "@/lib/services/finance";
import type { PurchaseSuggestion } from "@/lib/finance-suggestions";
import { householdMemberNames } from "@/lib/household";
import { findRecurringCandidates } from "@/lib/finance-summary";
import {
  billsDueWithin,
  budgetProgress,
  buildMoneyDateSummary,
  moneyDateWeekKey,
  suggestBillsFromRecurring,
} from "@/lib/finance-planning";
import { formatUSDFromCents } from "@/lib/money";
import { requireViewerContext } from "@/lib/viewer-context";
import {
  HouseholdPlanningSection,
  type HouseholdPlanningData,
} from "./_components/household-planning-section";
import { FinanceScopeSwitcher } from "./_components/scope-switcher";
import { InsightsSection } from "./_components/insights-section";
import { CategoryTrendsCard, NextMonthCard } from "./_components/spending-trends";
import { categoryTrends } from "@/lib/finance-trends";
import { PaychecksForm, PotsCard, SalaryBudgetCard } from "./_components/salary-budget";
import { deriveSalary, type SalaryView } from "./_lib/derive-salary";
import { spendCategoryChoices } from "@/lib/finance-categories";
import { PlanningSection } from "./_components/planning-section";
import { LogButton } from "./_components/log-button";
import { PageHeader, Segmented, StatGrid, StatTile } from "@/components/ui";
import { NeedsYou } from "./_components/needs-you";
import { RecentEntries } from "./_components/recent-entries";
import { buildNeedsYou } from "./_lib/needs-you";
import { PaceCard, paceHeadline } from "./_components/pace-card";
import { EntryList } from "./_components/entry-list";
import { WeeklyCheckIn } from "./_components/weekly-check-in";
import {
  AccountList,
  GoalMarkerList,
  NetWorthSummary,
  ProjectionCard,
} from "./_components/net-worth";
import { FlexibleLimitForm } from "./_components/tracking-forms";
import { ShortcutPanel } from "./_components/shortcut-panel";
import { CardBills } from "./_components/card-bills";
import { ImportHistory, type ImportBatchView } from "./_components/import-history";
import { ShopRules } from "./_components/shop-rules";
import { SectionCard } from "./_components/ui";
import { AccountsPanel } from "./accounts-panel";
import { GoalsPanel } from "./goals-panel";
import { LinkedConnectionsPanel } from "./linked-connections-panel";
import { UploadForm } from "./upload-form";
import { ClearButton } from "./clear-button";
import { deriveFinanceDashboard } from "./_lib/derive";
import { deriveTracking, type TrackingView } from "./_lib/derive-tracking";
import { shortDay, spendingGapLabel } from "@/lib/finance-freshness";
import { WhereMoneyIs } from "./_components/where-money-is";
import { EnoughCard } from "./_components/enough-card";
import { MoneyLadderCard } from "./_components/money-ladder-card";
import { Why } from "@/components/ui/why";
import { deriveLadder } from "./_lib/derive-ladder";
import { getEnough as financeGetEnough, getLadder } from "@/lib/services/finance";
import type { LadderView } from "@/lib/finance-ladder";
import { enoughFieldText, enoughView } from "@/lib/finance-enough";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "spending", label: "Spending" },
  { key: "accounts", label: "Accounts" },
  { key: "plan", label: "Plan" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

function fmt(cents: number) {
  return formatUSDFromCents(cents, { maximumFractionDigits: 0 });
}

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; add?: string; filter?: string }>;
}) {
  const context = await requireViewerContext();
  if (!context.financeVisible) {
    redirect("/app");
  }
  const params = await searchParams;
  const tab: TabKey = TABS.some((t) => t.key === params.tab) ? (params.tab as TabKey) : "overview";
  const userId = context.financeUserId;

  const now = new Date();
  const suggestions = tab === "overview" ? await listOpenPurchaseSuggestions(userId, now) : [];
  const weekKey = moneyDateWeekKey(now);
  const [
    accounts,
    goals,
    linkedConnections,
    count,
    history,
    budgets,
    bills,
    moneyDateDone,
    names,
    snapshots,
    plans,
    checks,
    importBatches,
    paychecks,
    shopRules,
    enough,
    ladderAnswers,
  ] = await Promise.all([
    listAccounts(userId),
    listGoals(userId),
    listLinkedConnections(userId),
    countTransactions(userId),
    listTransactions(userId, { limit: 2000 }),
    listBudgets(userId),
    listBills(userId),
    getMoneyDateDone(userId, weekKey).catch(() => null),
    context.householdId
      ? householdMemberNames(context.householdId).catch(() => ({}) as Record<string, string>)
      : Promise.resolve({} as Record<string, string>),
    listBalanceSnapshots(userId),
    listAccountPlans(userId),
    listStatementChecks(userId),
    listImportBatches(userId).catch(() => []),
    listPaychecks(userId),
    listShopRules(userId),
    tab === "plan" ? financeGetEnough(userId) : Promise.resolve(null),
    tab === "plan" || tab === "overview" ? getLadder(userId) : Promise.resolve(null),
  ]);

  const data = deriveFinanceDashboard({ accounts, goals, history, count });
  const categoryChoices = spendCategoryChoices(history);
  const tracking = deriveTracking({
    accounts,
    history,
    budgets,
    bills,
    goals,
    snapshots: snapshots.snapshots,
    plans: plans.plans,
    checks: checks.checks,
    names,
    viewerUserId: context.ownerUserId,
    now,
  });
  const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n;
  const salary = deriveSalary({
    paychecks,
    history,
    bills,
    goals,
    accounts,
    hasLimits: tracking.categoryBudgets.length > 0,
    people: [
      ...(names[context.ownerUserId] ? [names[context.ownerUserId]!] : []),
      ...Object.entries(names)
        .filter(([id]) => id !== context.ownerUserId)
        .map(([, n]) => n),
    ].map(firstName),
    now,
  });
  const ladder = deriveLadder({
    answers: ladderAnswers,
    accounts,
    plans: plans.plans,
    goals,
    moneyMap: tracking.moneyMap,
    mustPayEstimateCents: salary.mustPayCents,
    names: Object.keys(names).length > 1 || !paychecks.length ? salary.people : paychecks.map((p) => p.name),
    now,
  });
  const planning = derivePlanning({
    budgets: tracking.categoryBudgets,
    bills,
    history,
    now,
    weekKey,
    moneyDateDone,
    names,
  });
  planning.sharedWith = context.financeScope === "household" ? context.householdName : null;
  const setupReady = snapshots.ready && plans.ready && checks.ready;
  let shortcut: { endpoint: string; hasKey: boolean } | null = null;
  if (tab === "spending") {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "aucosto.com";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    shortcut = {
      endpoint: `${proto}://${host}/api/finance/entries`,
      hasKey: await hasShortcutKey(context.ownerUserId),
    };
  }

  return (
    <div className="space-y-8 pb-6">
      <PageHeader
        title="Money"
        // The Household / Just me switch below says who sees this, when it's there.
        subtitle={
          context.householdUserId && !context.isDemoMode
            ? undefined
            : planning.sharedWith
              ? `Shared with ${planning.sharedWith}`
              : "Just you"
        }
        actions={<LogButton autoOpen={params.add === "1"} className="hidden lg:inline-flex" />}
      />
      {context.householdUserId && !context.isDemoMode ? (
        <FinanceScopeSwitcher
          scope={context.financeScope}
          householdName={context.householdName ?? "Household"}
        />
      ) : null}

      <div
        className="sticky top-0 z-20 -mx-2 px-2 py-2 sm:mx-0 sm:px-0"
        style={{
          background: "color-mix(in oklab, var(--bg-page) 92%, transparent)",
          backdropFilter: "blur(6px)",
          borderBottom: "1px solid var(--border-faint)",
        }}
      >
        <Segmented
          aria-label="Finance sections"
          value={tab}
          options={TABS.map((t) => {
            const badge =
              t.key === "spending" && tracking.toSortCount
                ? tracking.toSortCount
                : t.key === "accounts" && tracking.statementsDue.length
                  ? tracking.statementsDue.length
                  : null;
            return {
              value: t.key,
              label: badge ? `${t.label} · ${badge}` : t.label,
              href: t.key === "overview" ? "/app/finance" : `/app/finance?tab=${t.key}`,
            };
          })}
        />
      </div>

      {tab === "overview" ? (
        <OverviewTab
          tracking={tracking}
          planning={planning}
          salary={salary}
          suggestions={suggestions}
          ladder={ladder}
          now={now}
        />
      ) : null}

      {tab === "spending" ? (
        <div className="space-y-10">
          <EntryList
            entries={tracking.entries}
            accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
            categories={[...categoryChoices, "Income"]}
            pots={salary.pots.map((p) => ({ id: p.id, name: p.name }))}
            initialFilter={params.filter === "to_sort" ? "to_sort" : params.filter === "pending" ? "pending" : "all"}
          />
          {count > history.length ? (
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              Showing the latest {history.length} of {count} entries.
            </p>
          ) : null}
          {shortcut && !context.isDemoMode ? (
            <Collapsible title="Log from your iPhone">
              <ShortcutPanel endpoint={shortcut.endpoint} hasKey={shortcut.hasKey} />
            </Collapsible>
          ) : null}
          {history.length > 0 ? <CategoryTrendsCard trends={categoryTrends({ history, now })} /> : null}
          {history.length > 0 ? (
            <Collapsible title={`What ${salary.forecast.month.toLocaleDateString([], { month: "long" })} will likely cost`}>
              <NextMonthCard forecast={salary.forecast} />
            </Collapsible>
          ) : null}
          {count > 0 ? (
            <Collapsible title="Patterns and recurring charges">
              <InsightsSection data={data} />
            </Collapsible>
          ) : null}
        </div>
      ) : null}

      {tab === "accounts" ? (
        <div className="space-y-10">
          <CardBills
            cards={tracking.cards.map((c) => ({
              id: c.id,
              name: c.name,
              statementBalanceCents: c.statementBalanceCents,
              dueDay: c.dueDate ? dayKeyOf(c.dueDate) : null,
              daysUntil: c.daysUntil,
              waitingForStatement: c.waitingForStatement,
              lastMonth:
                c.lastMonth.chargedCents || c.lastMonth.paidCents
                  ? {
                      label: c.lastMonth.start.toLocaleDateString([], { month: "long" }),
                      chargedCents: c.lastMonth.chargedCents,
                      paidCents: c.lastMonth.paidCents,
                    }
                  : null,
            }))}
            safe={tracking.safe}
            payFrom={(() => {
              const a = accounts.find((x) => x.id === tracking.payFromAccountId);
              return a ? { id: a.id, name: a.name } : null;
            })()}
          />
          <NetWorthSummary points={tracking.netWorthPoints} ready={snapshots.ready} />
          <SectionCard
            title="Accounts"
            subtitle="Check card and bank statements once a month. For everything else, just update the balance."
          >
            <div className="mb-4 flex flex-wrap gap-2">
              <Link href="/app/finance/catch-up?only=invest" className="btn-ink">
                Monthly balance check-in
              </Link>
              <Link href="/app/finance/catch-up" className="btn-ghost">
                Update every balance
              </Link>
            </div>
            <AccountList accounts={tracking.accountRows} />
          </SectionCard>
          <div className="space-y-3">
            <Collapsible
              title={accounts.length ? "Add or edit accounts" : "Add your first account"}
              defaultOpen={accounts.length === 0}
            >
              <AccountsPanel
                accounts={accounts.map((account) => ({
                  id: account.id,
                  name: account.name,
                  kind: account.kind,
                  syncSource: account.syncSource,
                  includeInNetWorth: account.includeInNetWorth,
                  includeInCashPosition: account.includeInCashPosition,
                  currentBalanceCents: account.currentBalanceCents,
                  statementBalanceCents: account.statementBalanceCents,
                  balanceUpdatedAt: account.balanceUpdatedAt.toISOString(),
                  dueDate: account.dueDate?.toISOString() ?? null,
                  creditLimitCents: account.creditLimitCents,
                }))}
              />
            </Collapsible>
            <Collapsible title="Import bank files (CSV or PDF)">
              <p className="mb-3 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                Add one file per account. Anything you already
                logged is matched and confirmed, not added twice; the rest comes in as new entries. To
                also lock a month against the statement&rsquo;s balance, use &ldquo;Check a
                statement&rdquo; on the account.
              </p>
              <UploadForm accounts={accounts.map((a) => ({ id: a.id, name: a.name }))} />
            </Collapsible>
            {importBatches.length > 0 ? (
              <Collapsible title={`Past imports (${importBatches.length})`} defaultOpen>
                <ImportHistory batches={importBatches.map(importBatchView)} />
              </Collapsible>
            ) : null}
            {linkedConnections.length > 0 ? (
              <Collapsible title="Linked banks">
                <LinkedConnectionsPanel {...getTellerConnectConfig()} connections={linkedConnections} />
              </Collapsible>
            ) : null}
            {count > 0 ? (
              <Collapsible title="Danger zone">
                <ClearButton />
              </Collapsible>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === "plan" ? (
        <div className="space-y-12">
          {/* The weekly check-in is the thing to do here; setup follows. */}
          <div id="money-date" className="scroll-mt-20">
            <WeeklyCheckIn
              moneyDate={planning.moneyDate}
              done={planning.moneyDateDone}
              shared={Boolean(planning.sharedWith)}
              toSortCount={tracking.toSortCount}
              pendingCount={tracking.pendingCount}
              paceLine={spendingGapLabel(tracking.freshness, now) ?? paceHeadline(tracking.pacing)}
              statementsDue={tracking.statementsDue}
              staleBalances={tracking.staleBalances}
              billsDue={planning.bills.filter((b) => b.daysUntil <= 7)}
              cardsDue={tracking.cards
                .filter((c) => !c.waitingForStatement && c.daysUntil !== null && c.daysUntil <= 7)
                .map((c) => ({ id: c.id, name: c.name, amountCents: c.statementBalanceCents ?? 0, daysUntil: c.daysUntil! }))}
              checkInDue={tracking.checkInDue.length > 0}
              safeShortCents={tracking.safe && tracking.safe.safeCents < 0 ? -tracking.safe.safeCents : 0}
            />
          </div>
          <div id="ladder" className="scroll-mt-20">
            <SectionCard title="Money ladder" subtitle="Where the next dollar should go, one step at a time.">
              <MoneyLadderCard
                key={JSON.stringify(ladder.answers)}
                view={ladder}
                asOf={ladder.balancesAsOf ? shortDay(ladder.balancesAsOf, now) : null}
                why={
                  <Why
                    id={ladder.current.id === "cushion" || ladder.current.id === "emergency" ? "emergency-fund" : "money-order"}
                    label="Why this step?"
                    list={false}
                    className="mt-3"
                  />
                }
              />
            </SectionCard>
          </div>
          <SectionCard
            title="Enough"
            subtitle="Two numbers instead of a vague goal: what security costs, and a year of runway for the company."
          >
            <EnoughCard
              why={<Why id="enough" list={false} className="mt-1.5" />}
              view={
                enough
                  ? enoughView(enough, tracking.netWorthPoints.at(-1)?.totalCents ?? 0)
                  : null
              }
              initial={{
                downPayment: enoughFieldText(enough?.downPaymentCents ?? 0),
                yearlySpend: enoughFieldText(enough?.yearlySpendCents ?? 0),
                familySupportYearly: enoughFieldText(enough?.familySupportYearlyCents ?? 0),
                founderMonthly: enoughFieldText(enough?.founderMonthlyCents ?? 0),
                partnerMonthly: enoughFieldText(enough?.partnerMonthlyCents ?? 0),
                companyMonthly: enoughFieldText(enough?.companyMonthlyCents ?? 0),
              }}
              suggestedYearlySpend={(() => {
                const monthly =
                  tracking.pacing.fixedMonthlyCents +
                  tracking.pacing.occasionalMonthlyCents +
                  (tracking.flexibleLimitCents ?? tracking.suggestedLimitCents ?? 0);
                return monthly > 0 ? enoughFieldText(monthly * 12) : null;
              })()}
            />
          </SectionCard>
          <SectionCard
            title="Paychecks"
            subtitle="Which pay you live on and which goes to saving and investing. The budget builds itself on the live-on pay."
          >
            <PaychecksForm initial={salary.paycheckRows} detected={salary.detectedCents} />
          </SectionCard>
          {salary.budget ? (
            <SalaryBudgetCard
              budget={salary.budget}
              liveName={salary.liveName}
              investName={salary.investName}
              flexibleCents={salary.flexibleCents}
              hasLimits={salary.hasLimits}
            />
          ) : null}
          <PotsCard pots={salary.pots} emergencyTargetCents={salary.emergencyTargetCents ? ladder.emergencyTargetCents || salary.emergencyTargetCents : null} heldIn={salary.heldIn} />
          <SectionCard
            title="Monthly spending money"
            subtitle="The everyday money: groceries, eating out, shopping, fun. Each week gets a fair share of what's left."
          >
            <FlexibleLimitForm
              currentCents={tracking.flexibleLimitCents}
              suggestedCents={tracking.suggestedLimitCents}
              label={tracking.flexibleLimitCents ? "Update" : "Save"}
            />
            <dl className="mt-4 grid grid-cols-2 gap-3 text-[0.8125rem] sm:grid-cols-3">
              <div>
                <dt style={{ color: "var(--text-faint)" }}>Fixed bills</dt>
                <dd className="tabular" style={{ color: "var(--text)" }}>
                  {fmt(tracking.pacing.fixedMonthlyCents)}/mo
                </dd>
              </div>
              <div>
                <dt style={{ color: "var(--text-faint)" }}>Yearly costs, set aside</dt>
                <dd className="tabular" style={{ color: "var(--text)" }}>
                  {fmt(tracking.pacing.occasionalMonthlyCents)}/mo
                </dd>
              </div>
              {tracking.suggestedLimitCents ? (
                <div>
                  <dt style={{ color: "var(--text-faint)" }}>Your recent average</dt>
                  <dd className="tabular" style={{ color: "var(--text)" }}>
                    {fmt(tracking.suggestedLimitCents)}/mo
                  </dd>
                </div>
              ) : null}
            </dl>
          </SectionCard>

          <Collapsible title={`Remembered shops (${shopRules.length})`}>
            <ShopRules
              rules={shopRules.map((r) => ({
                id: r.id,
                match: r.match,
                name: r.name,
                category: r.category,
                ownerName: Object.keys(names).length > 1 ? (names[r.ownerUserId]?.split(" ")[0] ?? null) : null,
              }))}
            />
          </Collapsible>

          <HouseholdPlanningSection data={planning} />

          <SectionCard
            title="Where net worth is heading"
            subtitle="Today's balances carried forward with what goes in each month."
          >
            <ProjectionCard
              points={tracking.projection}
              ready={plans.ready}
              accounts={accounts
                .filter((a) => a.includeInNetWorth)
                .map((a) => ({
                  id: a.id,
                  name: a.name,
                  kind: a.kind,
                  monthlyContributionCents: tracking.planByAccount.get(a.id)?.monthlyContributionCents ?? 0,
                  annualGrowthBps: tracking.planByAccount.get(a.id)?.annualGrowthBps ?? 0,
                }))}
              extraMonthlySavingsCents={tracking.extraMonthlySavingsCents}
              goalMarkers={tracking.goalMarkers
                .filter((g) => g.at !== null)
                .map((g) => ({ name: g.name, at: g.at!, monthIndex: g.monthIndex }))}
            />
            <div className="mt-3">
              <GoalMarkerList markers={tracking.goalMarkers} />
            </div>
          </SectionCard>

          <PlanningSection data={data} showOutlook={false} />

          <Collapsible title={goals.length ? `Edit pots and goals (${goals.length})` : "Add a goal"} defaultOpen={goals.length === 0}>
            <GoalsPanel
              goals={goals.map((goal) => ({
                id: goal.id,
                name: goal.name,
                owner: goal.owner,
                category: goal.category,
                targetAmountCents: goal.targetAmountCents,
                currentAmountCents: goal.currentAmountCents,
                targetDate: goal.targetDate?.toISOString() ?? null,
                monthlyContributionCents: goal.monthlyContributionCents,
                status: goal.status,
                notes: goal.notes,
              }))}
            />
          </Collapsible>
        </div>
      ) : null}

      {!setupReady ? (
        <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Net worth history, statement checks and projection settings turn on after a one-time
          database update (scripts/create-finance-tracking.sql).
        </p>
      ) : null}
    </div>
  );
}

function OverviewTab({
  tracking,
  planning,
  salary,
  suggestions,
  ladder,
  now,
}: {
  tracking: TrackingView;
  planning: HouseholdPlanningData;
  salary: SalaryView;
  suggestions: PurchaseSuggestion[];
  ladder: LadderView;
  now: Date;
}) {
  const nw = tracking.netWorthPoints;
  const today = nw.at(-1) ?? null;
  const previous = nw.length >= 2 ? nw[nw.length - 2]! : null;
  const savings = tracking.savings;
  const items = buildNeedsYou({
    toSortCount: tracking.toSortCount,
    cards: tracking.cards,
    payFromAccountId: tracking.payFromAccountId,
    safeShortCents: tracking.safe && tracking.safe.safeCents < 0 ? -tracking.safe.safeCents : 0,
    statementsDue: tracking.statementsDue,
    bills: planning.bills,
    balancesToUpdate: tracking.checkInDue.length,
    checkInDone: Boolean(planning.moneyDateDone),
    suggestions,
    now,
  });
  return (
    <div className="space-y-8">
      {tracking.freshness.staleAsOf || tracking.catchUp ? (
        <section
          aria-label="Money is out of date"
          className="rounded-md px-4 py-3"
          style={{ background: "var(--attention-tint)", borderLeft: "3px solid var(--attention)" }}
        >
          <p className="text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
            {tracking.freshness.staleAsOf
              ? `These numbers are from ${shortDay(tracking.freshness.staleAsOf, now)}, ${tracking.freshness.staleDays} days ago`
              : "Some balances are over a month old"}
          </p>
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            Add your bank files and the missing weeks fill in, or type in today&rsquo;s balances and start fresh.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Link href="/app/finance/catch-up" className="btn-ink">
              Add bank files
            </Link>
            <Link href="/app/finance/catch-up#balances" className="btn-ghost">
              Type balances
            </Link>
          </div>
        </section>
      ) : null}
      <PaceCard pacing={tracking.pacing} suggestedLimitCents={tracking.suggestedLimitCents} freshness={tracking.freshness} now={now} />
      <NeedsYou items={items} />
      <WhereMoneyIs
        map={tracking.moneyMap}
        staleSince={tracking.freshness.staleAsOf ? shortDay(tracking.freshness.staleAsOf, now) : null}
      />
      <Link
        href="/app/finance?tab=plan#ladder"
        className="flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors hover:bg-bg-hover"
        style={{ borderColor: "var(--border-soft)" }}
        data-testid="ladder-line"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Where the next dollar goes
          </span>
          <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
            {ladder.shortLine}
          </span>
          {ladder.current.fromBalances && ladder.balancesAsOf ? (
            <span className="block text-[0.75rem]" style={{ color: "var(--attention)" }}>
              From balances of {shortDay(ladder.balancesAsOf, now)}
            </span>
          ) : null}
        </span>
        <span aria-hidden style={{ color: "var(--text-faint)" }}>›</span>
      </Link>
      <RecentEntries entries={tracking.entries} />
      <StatGrid columns={2} aria-label="Money at a glance">
        <StatTile
          href="/app/finance?tab=accounts"
          label="Net worth"
          value={today ? fmt(today.totalCents) : "Add accounts"}
          hint={
            today && previous
              ? `${netChangeLabel(today.totalCents - previous.totalCents)} since ${previous.at.toLocaleDateString([], { month: "short", day: "numeric" })}`
              : "See accounts"
          }
        />
        <StatTile
          href="/app/finance?tab=plan"
          label="Saved this month"
          value={savings.rate !== null ? `${Math.round(savings.rate * 100)}%` : fmt(savings.savedCents)}
          hint={
            savings.rate !== null
              ? `${fmt(savings.savedCents)} of ${fmt(savings.incomeCents)} income`
              : salary.budget
                ? "log paychecks to see a rate"
                : "add paychecks under Plan"
          }
        />
      </StatGrid>
    </div>
  );
}

function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function netChangeLabel(cents: number): string {
  if (cents === 0) return "No change";
  return `${cents > 0 ? "+" : "−"}${fmt(Math.abs(cents))}`;
}

function importBatchView(b: Awaited<ReturnType<typeof listImportBatches>>[number]): ImportBatchView {
  const day = (d: Date, year: boolean) =>
    d.toLocaleDateString([], { month: "short", day: "numeric", year: year ? "numeric" : undefined });
  const sameYear = b.firstDate.getFullYear() === b.lastDate.getFullYear();
  return {
    from: b.from.toISOString(),
    to: b.to.toISOString(),
    importedLabel: b.from.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
    rangeLabel: `${day(b.firstDate, !sameYear)} – ${day(b.lastDate, true)}`,
    count: b.count,
    confirmed: b.confirmed,
    accounts: b.accounts,
    spentCents: b.spentCents,
    incomeCents: b.incomeCents,
  };
}

function Collapsible({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="group rounded-md" style={{ border: "1px solid var(--border-soft)" }} open={defaultOpen}>
      <summary
        className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[0.875rem] font-medium transition-colors hover:bg-bg-hover"
        style={{ color: "var(--text)" }}
      >
        <svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="transition-transform group-open:rotate-90">
          <path d="m4 3 2.5 2.5L4 8" />
        </svg>
        {title}
      </summary>
      <div className="px-3 py-3" style={{ borderTop: "1px solid var(--border-faint)" }}>
        {children}
      </div>
    </details>
  );
}

function derivePlanning(input: {
  budgets: Awaited<ReturnType<typeof listBudgets>>;
  bills: Awaited<ReturnType<typeof listBills>>;
  history: Awaited<ReturnType<typeof listTransactions>>;
  now: Date;
  weekKey: string;
  moneyDateDone: { at: Date; actorUserId: string | null } | null;
  names: Record<string, string>;
}): HouseholdPlanningData {
  const progress = budgetProgress(input.budgets, input.history, input.now);
  const idByCategory = new Map(input.budgets.map((b) => [b.category, b.id]));
  const dueSoon = billsDueWithin(input.bills, input.now, 7);
  const recurring = findRecurringCandidates(input.history, { limit: 8 });
  const suggestions = suggestBillsFromRecurring(
    recurring,
    input.bills.map((b) => b.name),
  ).slice(0, 4);
  const toDateInput = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return {
    budgets: progress.map((p) => ({ ...p, id: idByCategory.get(p.category)! })),
    bills: billsDueWithin(input.bills, input.now, 3660),
    billSuggestions: suggestions.map((s) => ({
      name: s.name,
      amount: (s.amountCents / 100).toFixed(2),
      nextDueAt: toDateInput(s.nextDueAt),
    })),
    moneyDate: buildMoneyDateSummary({
      transactions: input.history,
      budgets: progress,
      billsDueSoon: dueSoon.length,
      now: input.now,
    }),
    moneyDateDone: input.moneyDateDone
      ? {
          at: input.moneyDateDone.at,
          by: input.moneyDateDone.actorUserId
            ? (input.names[input.moneyDateDone.actorUserId] ?? null)
            : null,
        }
      : null,
    sharedWith: null,
  };
}
