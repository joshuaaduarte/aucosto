"use server";

import { revalidatePath } from "next/cache";
import type { FinanceCategory } from "@/lib/finance-categories";
import type { FinanceAccountKind } from "@/lib/finance-accounts";
import type {
  FinanceGoalCategory,
  FinanceGoalOwner,
  FinanceGoalStatus,
} from "@/lib/finance-goals";
import { parseTransactionsCsv } from "@/lib/csv";
import { withFinanceUser } from "@/lib/server-action";
import { parseCurrencyToCents } from "@/lib/finance-accounts";
import { parseEnoughAmount } from "@/lib/finance-enough";
import { setFinanceScope } from "../settings/household-actions";
import * as financeService from "@/lib/services/finance";
import { z } from "zod";
import { currentActorUserId } from "@/lib/actor";
import { endOfDayAnchor } from "@/lib/finance-anchor";
import { parseAmountInput } from "@/lib/finance-entries";
import { FLEXIBLE_BUDGET_KEY } from "@/lib/finance-pacing";
import { formatUSDFromCents } from "@/lib/money";
import { looksLikeYourName } from "@/lib/finance-shop-rules";
import { parseStatementPdf } from "@/lib/statement-import";

export type UploadState =
  | {
      ok: true;
      source: "csv" | "statement";
      imported: number;
      skipped: number;
      deduped: number;
      /** Rows that confirmed entries you'd already logged. */
      matched?: number;
      /** Of those, how many took the bank's different amount. */
      adjusted?: number;
      bankLabel?: string;
      /** A card file listed purchases as positive; they were turned around. */
      flipped?: boolean;
      /** The file's running balance vs your typed balance, walked back. */
      balanceCheck?: { diffCents: number; day: string } | null;
      /** The file's closing balance, newer than yours: offer it. */
      fileBalance?: { cents: number; day: string; dayKey: string } | null;
    }
  | { ok: false; error: string }
  | undefined;

export type AccountState =
  | { ok: true }
  | { ok: false; error: string }
  | undefined;

export type GoalState =
  | { ok: true }
  | { ok: false; error: string }
  | undefined;

export type LinkedConnectionState =
  | {
      ok: true;
      message: string;
      accountCount?: number;
      transactionCount?: number;
    }
  | { ok: false; error: string }
  | undefined;

function revalidateFinance() {
  revalidatePath("/app");
  revalidatePath("/app/finance");
  revalidatePath("/app/finance/sort");
}

function checkView(check: financeService.ImportResult["balanceCheck"]) {
  if (!check) return null;
  return {
    diffCents: check.diffCents,
    day: check.asOf.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }),
  };
}

function fileBalanceView(balance: financeService.ImportResult["fileBalance"]) {
  if (!balance) return null;
  return {
    cents: balance.balanceCents,
    day: balance.asOf.toLocaleDateString([], { month: "short", day: "numeric" }),
    dayKey: balance.asOf.toLocaleDateString("en-CA"),
  };
}

function importAccountId(formData: FormData): string | null {
  const value = formData.get("accountId");
  return typeof value === "string" && value ? value : null;
}

/** One bank file, CSV or PDF, told apart by its name and type. */
export async function importMoneyFile(formData: FormData): Promise<UploadState> {
  const file = formData.get("file");
  const isPdf = file instanceof File && (file.type === "application/pdf" || /\.pdf$/i.test(file.name));
  return isPdf ? uploadStatementPdf(formData) : uploadCsv(formData);
}

const fileBalanceSchema = z.object({
  accountId: z.string().min(1),
  balanceCents: z.number().int(),
  dayKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Take an imported file's closing balance as the account's balance. */
export async function setBalanceFromFile(input: {
  accountId: string;
  balanceCents: number;
  dayKey: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  return withFinanceUser(async (userId) => {
    const parsed = fileBalanceSchema.parse(input);
    await financeService.catchUpBalances(userId, {
      balances: [{ accountId: parsed.accountId, balanceCents: parsed.balanceCents }],
      asOf: endOfDayAnchor(parseDateOnly(parsed.dayKey), new Date()),
    });
    revalidateFinance();
    return { ok: true as const };
  }, "Could not save the balance.");
}

async function uploadCsv(
  formData: FormData,
): Promise<UploadState> {
  return withFinanceUser<UploadState>(async (userId) => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Pick a CSV file first." };
    }
    if (file.size > 5_000_000) {
      return { ok: false, error: "File is over 5MB; split it first." };
    }

    const text = await file.text();
    const { rows, skipped } = parseTransactionsCsv(text);

    if (rows.length === 0) {
      return {
        ok: false,
        error:
          "No transactions parsed. Need a header row with Date, Amount (or Debit/Credit), and Description.",
      };
    }

    const { imported, deduped, matched, adjusted, flipped, balanceCheck, fileBalance } = await financeService.importTransactions(
      userId,
      rows,
      { financeAccountId: importAccountId(formData) },
    );
    revalidateFinance();
    return {
      ok: true,
      source: "csv",
      imported,
      skipped,
      deduped,
      matched,
      adjusted,
      flipped,
      balanceCheck: checkView(balanceCheck),
      fileBalance: fileBalanceView(fileBalance),
    };
  }, "Could not import CSV.");
}

async function uploadStatementPdf(
  formData: FormData,
): Promise<UploadState> {
  return withFinanceUser<UploadState>(async (userId) => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Pick a PDF statement first." };
    }
    if (file.size > 10_000_000) {
      return { ok: false, error: "File is over 10MB; split it first." };
    }

    const result = await financeService.importStatement(userId, {
      fileName: file.name,
      mimeType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    }, { financeAccountId: importAccountId(formData) });

    revalidateFinance();
    return {
      ok: true,
      source: "statement",
      imported: result.imported,
      skipped: result.skipped,
      deduped: result.deduped,
      matched: result.matched,
      adjusted: result.adjusted,
      bankLabel: result.bankLabel,
      flipped: result.flipped,
      balanceCheck: checkView(result.balanceCheck),
      fileBalance: fileBalanceView(result.fileBalance),
    };
  }, "Could not import statement PDF.");
}

export async function updateTransactionCategory(
  id: string,
  category: FinanceCategory,
) {
  await withFinanceUser(async (userId) => {
    await financeService.updateTransactionCategory(userId, id, category);
    revalidateFinance();
    return { ok: true as const };
  });
}

export async function updateMatchingTransactionCategories(
  description: string,
  account: string | null,
  category: FinanceCategory,
) {
  const result = await withFinanceUser(async (userId) => {
    const count = await financeService.updateMatchingTransactionCategories(userId, {
      description,
      account,
      category,
    });
    revalidateFinance();
    return { ok: true as const, count };
  });
  return "ok" in result && result.ok ? result.count : 0;
}

const undoImportSchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
});

export async function undoFinanceImport(input: { from: string; to: string }) {
  return withFinanceUser(async (userId) => {
    const parsed = undoImportSchema.safeParse(input);
    if (!parsed.success) return { ok: false as const, error: "That import couldn't be found." };
    const removed = await financeService.deleteImportBatch(userId, {
      from: new Date(parsed.data.from),
      to: new Date(parsed.data.to),
    });
    revalidateFinance();
    return { ok: true as const, removed };
  });
}

export async function deleteAllTransactions() {
  await withFinanceUser(async (userId) => {
    await financeService.deleteAllTransactions(userId);
    revalidateFinance();
    return { ok: true as const };
  });
}

export async function saveFinanceAccount(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  return withFinanceUser<AccountState>(async (userId) => {
    await financeService.saveAccount(userId, {
      id: String(formData.get("id") ?? "").trim() || undefined,
      name: String(formData.get("name") ?? ""),
      kind: String(formData.get("kind") ?? "checking") as FinanceAccountKind,
      includeInNetWorth: formData.get("includeInNetWorth") === "on",
      includeInCashPosition: formData.get("includeInCashPosition") === "on",
      currentBalance: String(formData.get("currentBalance") ?? ""),
      balanceUpdatedAt: String(formData.get("balanceUpdatedAt") ?? ""),
      statementBalance: String(formData.get("statementBalance") ?? ""),
      dueDate: String(formData.get("dueDate") ?? ""),
      creditLimit: String(formData.get("creditLimit") ?? ""),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not save account.");
}

export async function saveFinanceGoal(
  _prev: GoalState,
  formData: FormData,
): Promise<GoalState> {
  return withFinanceUser<GoalState>(async (userId) => {
    await financeService.saveGoal(userId, {
      id: String(formData.get("id") ?? "").trim() || undefined,
      name: String(formData.get("name") ?? ""),
      owner: String(formData.get("owner") ?? "shared") as FinanceGoalOwner,
      category: String(formData.get("category") ?? "general") as FinanceGoalCategory,
      targetAmount: String(formData.get("targetAmount") ?? ""),
      currentAmount: String(formData.get("currentAmount") ?? "0"),
      targetDate: String(formData.get("targetDate") ?? ""),
      monthlyContribution: String(formData.get("monthlyContribution") ?? ""),
      status: String(formData.get("status") ?? "active") as FinanceGoalStatus,
      notes: String(formData.get("notes") ?? ""),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not save goal.");
}

export async function linkTellerConnection(
  accessToken: string,
  enrollmentId?: string | null,
): Promise<LinkedConnectionState> {
  return withFinanceUser<LinkedConnectionState>(async (userId) => {
    const connection = await financeService.linkTellerConnection(userId, {
      accessToken,
      enrollmentId,
    });
    revalidateFinance();
    return {
      ok: true,
      message: `Linked ${connection.institutionName ?? "bank"} and synced ${connection.accountCount} account${connection.accountCount === 1 ? "" : "s"}.`,
    };
  }, "Could not link Teller connection.");
}

export async function syncLinkedFinanceConnection(
  connectionId: string,
): Promise<LinkedConnectionState> {
  return withFinanceUser<LinkedConnectionState>(async (userId) => {
    const result = await financeService.syncFinanceConnection(userId, connectionId);
    revalidateFinance();
    return {
      ok: true,
      message: `Synced ${result.accountCount} account${result.accountCount === 1 ? "" : "s"}.`,
      accountCount: result.accountCount,
      transactionCount: result.transactionCount,
    };
  }, "Could not sync linked account.");
}

export async function disconnectLinkedFinanceConnection(
  connectionId: string,
): Promise<LinkedConnectionState> {
  return withFinanceUser<LinkedConnectionState>(async (userId) => {
    await financeService.disconnectFinanceConnection(userId, connectionId);
    revalidateFinance();
    return {
      ok: true,
      message: "Disconnected linked bank sync. Imported data was left in place.",
    };
  }, "Could not disconnect linked account.");
}

// ── Budgets, bills, money date ───────────────────────────────────────────

export type PlanningState = { ok: true; message?: string } | { ok: false; error: string } | undefined;

/** "YYYY-MM-DD" → local noon (server TZ is pinned to the owner's zone). */
function parseDateOnly(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(Number.NaN);
  return new Date(`${value}T12:00:00`);
}

export async function saveFinanceBudget(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.saveBudget(userId, {
      category: String(formData.get("category") ?? ""),
      monthlyLimitCents: parseCurrencyToCents(String(formData.get("limit") ?? "")),
    });
    revalidateFinance();
    return { ok: true, message: "Budget saved." };
  }, "Could not save budget.");
}

export async function deleteFinanceBudget(id: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.deleteBudget(userId, id);
    revalidateFinance();
    return { ok: true };
  }, "Could not remove budget.");
}

export async function saveFinanceBill(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const amount = String(formData.get("amount") ?? "").trim();
    await financeService.saveBill(userId, {
      id: String(formData.get("id") ?? "").trim() || undefined,
      name: String(formData.get("name") ?? ""),
      amountCents: amount ? parseCurrencyToCents(amount) : null,
      cadence: String(formData.get("cadence") ?? "monthly"),
      nextDueAt: parseDateOnly(String(formData.get("nextDueAt") ?? "")),
      category: String(formData.get("category") ?? "") || null,
      autopay: formData.get("autopay") === "on",
      notes: String(formData.get("notes") ?? ""),
    });
    revalidateFinance();
    return { ok: true, message: "Bill saved." };
  }, "Could not save bill.");
}

export async function markFinanceBillPaid(id: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.markBillPaid(userId, id);
    revalidateFinance();
    return { ok: true };
  }, "Could not mark the bill paid.");
}

export async function archiveFinanceBill(id: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.archiveBill(userId, id);
    revalidateFinance();
    return { ok: true };
  }, "Could not remove the bill.");
}

export async function completeMoneyDate(weekKey: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey)) throw new Error("Bad week.");
    await financeService.markMoneyDateDone(userId, weekKey);
    revalidateFinance();
    return { ok: true };
  }, "Could not save.");
}

const EnoughInput = z.object({
  downPayment: z.string().max(20),
  yearlySpend: z.string().max(20),
  familySupportYearly: z.string().max(20),
  founderMonthly: z.string().max(20),
  partnerMonthly: z.string().max(20),
  companyMonthly: z.string().max(20),
});

/** Save the floor + runway numbers ("enough"). Blank fields count as $0. */
export async function saveEnough(input: unknown): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const parsed = EnoughInput.safeParse(input);
    if (!parsed.success) throw new Error("Check the amounts.");
    const read = (raw: string) => {
      if (!raw.trim()) return 0;
      const cents = parseEnoughAmount(raw);
      if (cents === null) throw new Error(`"${raw}" isn't an amount.`);
      return cents;
    };
    const d = parsed.data;
    await financeService.setEnough(userId, {
      downPaymentCents: read(d.downPayment),
      yearlySpendCents: read(d.yearlySpend),
      familySupportYearlyCents: read(d.familySupportYearly),
      founderMonthlyCents: read(d.founderMonthly),
      partnerMonthlyCents: read(d.partnerMonthly),
      companyMonthlyCents: read(d.companyMonthly),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not save.");
}

const LadderAnswerInput = z.enum(["done", "todo", "none"]).nullable();
const LadderInputSchema = z.object({
  mustPay: z.string().max(20),
  debt: LadderAnswerInput,
  debtAmount: z.string().max(20),
  hsa: LadderAnswerInput,
  people: z
    .array(z.object({ name: z.string().max(40), match: LadderAnswerInput, roth: LadderAnswerInput, k401: LadderAnswerInput }))
    .max(4),
});

/** Save the money ladder's answers. Blank amounts mean "work it out". */
export async function saveLadder(input: unknown): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const parsed = LadderInputSchema.safeParse(input);
    if (!parsed.success) throw new Error("Check the answers.");
    const d = parsed.data;
    const read = (raw: string) => {
      const cents = parseEnoughAmount(raw);
      if (cents === null) throw new Error(`"${raw}" isn't an amount.`);
      return cents;
    };
    await financeService.setLadder(userId, {
      year: new Date().getFullYear(),
      mustPayCents: read(d.mustPay),
      debt: d.debt,
      debtCents: d.debt === "todo" ? read(d.debtAmount) : 0,
      hsa: d.hsa,
      people: d.people.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not save.");
}

export async function switchFinanceScope(scope: "household" | "personal"): Promise<void> {
  await setFinanceScope(scope);
  revalidateFinance();
}

// ── Day-to-day tracking: quick add, edits, balances, projection, statements ──

export type EntryInput = {
  amount: string;
  direction: "out" | "in";
  description: string;
  category: string | null;
  accountId: string | null;
  /** "YYYY-MM-DD" in the viewer's own calendar. */
  date: string;
};

export type EntryResult =
  | { ok: true; id: string; summary: string }
  | { ok: false; error: string };

function entryFields(input: EntryInput) {
  const amountCents = parseAmountInput(input.amount);
  if (amountCents === null) throw new Error("Enter an amount, like 12.50.");
  return {
    amountCents,
    direction: input.direction === "in" ? ("in" as const) : ("out" as const),
    description: input.description,
    category: input.category,
    financeAccountId: input.accountId || null,
    date: parseDateOnly(input.date),
  };
}

export async function addFinanceEntry(input: EntryInput): Promise<EntryResult> {
  return withFinanceUser<EntryResult>(async (userId) => {
    const entry = await financeService.addEntry(userId, entryFields(input));
    revalidateFinance();
    const amount = formatUSDFromCents(Math.abs(entry.amount));
    return {
      ok: true,
      id: entry.id,
      summary:
        entry.amount < 0 ? `Logged ${amount} at ${entry.description}` : `Logged ${amount} coming in`,
    };
  }, "Could not log that.");
}

export async function updateFinanceEntry(id: string, input: EntryInput): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.updateEntry(userId, id, entryFields(input));
    revalidateFinance();
    return { ok: true };
  }, "Could not save the change.");
}

export async function deleteFinanceEntry(id: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.deleteEntry(userId, id);
    revalidateFinance();
    return { ok: true };
  }, "Could not remove it.");
}

export async function setEntryCategory(id: string, category: string | null): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.updateEntry(userId, id, { category });
    revalidateFinance();
    return { ok: true };
  }, "Could not save the category.");
}

/**
 * Give several entries the same category at once: the sort flow's "always
 * use this for <shop>" files every other unsorted entry from that shop and,
 * given the shop's text, remembers it for the person sorting.
 */
export async function setCategoryForEntries(
  ids: string[],
  category: string,
  rememberShop?: string,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const unique = [...new Set(ids)].slice(0, 200);
    for (const id of unique) {
      await financeService.updateEntry(userId, id, { category });
    }
    if (rememberShop?.trim()) {
      const shop = rememberShop.slice(0, 200);
      await financeService.saveShopRule(userId, {
        description: shop,
        category,
        ...(looksLikeYourName(shop) ? { name: shop.trim() } : {}),
      });
    }
    revalidateFinance();
    return { ok: true };
  }, "Could not save the category.");
}

export async function removeShopRule(id: string): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.deleteShopRule(userId, id);
    revalidateFinance();
    return { ok: true };
  }, "Could not remove that shop.");
}

export type MoveInput = {
  amount: string;
  fromAccountId: string;
  toAccountId: string;
  /** "YYYY-MM-DD" in the viewer's own calendar. */
  date: string;
};

export async function addFinanceMove(input: MoveInput): Promise<EntryResult> {
  return withFinanceUser<EntryResult>(async (userId) => {
    const amountCents = parseAmountInput(input.amount);
    if (amountCents === null) throw new Error("Enter an amount, like 250.");
    if (!input.fromAccountId || !input.toAccountId) throw new Error("Pick both accounts.");
    const move = await financeService.addMove(userId, {
      amountCents,
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      date: parseDateOnly(input.date),
    });
    revalidateFinance();
    return {
      ok: true,
      id: move.outId,
      summary: `Moved ${formatUSDFromCents(amountCents)} from ${move.from} to ${move.to}`,
    };
  }, "Could not save that move.");
}

export async function saveCardStatement(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const amountCents = parseAmountInput(String(formData.get("amount") ?? ""));
    const raw = String(formData.get("amount") ?? "").trim();
    const owed = amountCents ?? (/^\$?0+(\.0+)?$/.test(raw) ? 0 : null);
    if (owed === null) throw new Error("Enter what the statement says you owe.");
    await financeService.setCardStatement(userId, String(formData.get("cardId") ?? ""), {
      statementBalanceCents: owed,
      dueDate: parseDateOnly(String(formData.get("dueDate") ?? "")),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not save the statement.");
}

export async function markCardBillPaid(input: {
  cardId: string;
  fromAccountId: string | null;
  amountCents: number;
  date: string;
}): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.markCardPaid(userId, input.cardId, {
      fromAccountId: input.fromAccountId,
      amountCents: Math.max(0, Math.round(input.amountCents)),
      date: parseDateOnly(input.date),
    });
    revalidateFinance();
    return { ok: true };
  }, "Could not mark it paid.");
}

/** Approve (log) or dismiss a purchase an agent suggested. */
export async function answerPurchaseSuggestion(input: {
  id: string;
  approve: boolean;
}): Promise<PlanningState> {
  const parsed = z.object({ id: z.string().min(1).max(100), approve: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Unknown suggestion." };
  return withFinanceUser<PlanningState>(async (userId) => {
    if (parsed.data.approve) {
      // addEntry credits whoever is acting (withFinanceUser runs as the viewer).
      await financeService.approvePurchaseSuggestion(userId, parsed.data.id, null);
    } else {
      await financeService.dismissPurchaseSuggestion(userId, parsed.data.id);
    }
    revalidateFinance();
    return { ok: true };
  }, "Could not save that.");
}

/** "Log all": approve every suggestion in the group the person is looking at. */
export async function logAllPurchaseSuggestions(input: {
  ids: string[];
}): Promise<{ ok: true; logged: number } | { ok: false; error: string }> {
  const parsed = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(200) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Nothing to log." };
  return withFinanceUser<{ ok: true; logged: number } | { ok: false; error: string }>(async (userId) => {
    const logged = await financeService.approvePurchaseSuggestions(userId, parsed.data.ids, null);
    revalidateFinance();
    return { ok: true, logged };
  }, "Could not save that.");
}

const catchUpSchema = z.object({
  balances: z
    .array(z.object({ accountId: z.string().min(1), balance: z.string().max(40) }))
    .max(200),
  confirmBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  statements: z
    .array(
      z.object({
        accountId: z.string().min(1),
        statement: z.string().max(40),
        dueDate: z.string().max(10),
      }),
    )
    .max(50)
    .default([]),
});

export async function catchUpFinance(input: {
  balances: Array<{ accountId: string; balance: string }>;
  confirmBefore: string | null;
  /** Cards: the last statement balance and next due date, both or neither. */
  statements?: Array<{ accountId: string; statement: string; dueDate: string }>;
}): Promise<{ ok: true; updated: number; confirmed: number } | { ok: false; error: string }> {
  return withFinanceUser(async (userId) => {
    const parsed = catchUpSchema.parse(input);
    const statements = parsed.statements
      .filter((s) => s.statement.trim() !== "")
      .map((s) => {
        if (!s.dueDate) throw new Error("Add the due date for each card statement you typed.");
        let cents: number;
        try {
          cents = Math.abs(parseCurrencyToCents(s.statement));
        } catch {
          throw new Error(`"${s.statement}" isn't a statement balance. Use a number like 820.15.`);
        }
        return { accountId: s.accountId, statementBalanceCents: cents, dueDate: parseDateOnly(s.dueDate) };
      });
    const balances = parsed.balances
      .filter((b) => b.balance.trim() !== "")
      .map((b) => {
        let cents: number;
        try {
          cents = parseCurrencyToCents(b.balance);
        } catch {
          throw new Error(`"${b.balance}" isn't a balance. Use a number like 1520.40.`);
        }
        return { accountId: b.accountId, balanceCents: cents };
      });
    if (balances.length === 0 && !parsed.confirmBefore && statements.length === 0) {
      throw new Error("Type at least one new balance.");
    }
    for (const st of statements) {
      await financeService.setCardStatement(userId, st.accountId, {
        statementBalanceCents: st.statementBalanceCents,
        dueDate: st.dueDate,
      });
    }
    const result = await financeService.catchUpBalances(userId, {
      balances,
      asOf: new Date(),
      confirmBefore: parsed.confirmBefore ? parseDateOnly(parsed.confirmBefore) : null,
    });
    revalidateFinance();
    return { ok: true as const, ...result };
  }, "Could not save the balances.");
}

export async function updateFinanceBalance(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    await financeService.updateAccountBalance(
      userId,
      String(formData.get("accountId") ?? ""),
      parseCurrencyToCents(String(formData.get("balance") ?? "")),
      parseDateOnly(String(formData.get("asOf") ?? "")),
    );
    revalidateFinance();
    return { ok: true, message: "Balance updated." };
  }, "Could not update the balance.");
}

export async function saveFlexibleBudget(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const cents = parseCurrencyToCents(String(formData.get("limit") ?? ""));
    await financeService.saveBudget(userId, { category: FLEXIBLE_BUDGET_KEY, monthlyLimitCents: cents });
    revalidateFinance();
    return { ok: true, message: "Saved." };
  }, "Could not save.");
}

export async function saveFinanceAccountPlan(
  _prev: PlanningState,
  formData: FormData,
): Promise<PlanningState> {
  return withFinanceUser<PlanningState>(async (userId) => {
    const rate = String(formData.get("rate") ?? "").replace(/[%\s]/g, "");
    const rateNumber = rate === "" ? 0 : Number(rate);
    if (!Number.isFinite(rateNumber)) throw new Error("Enter a yearly rate like 6.");
    await financeService.saveAccountPlan(userId, String(formData.get("accountId") ?? ""), {
      monthlyContributionCents: parseCurrencyToCents(String(formData.get("monthly") ?? "")),
      annualGrowthBps: Math.round(rateNumber * 100),
    });
    revalidateFinance();
    return { ok: true, message: "Saved." };
  }, "Could not save.");
}

export type StatementLineView = { key: string; date: string; amount: number; description: string };

export type StatementPreviewState =
  | {
      ok: true;
      accountId: string;
      kind: string;
      lines: StatementLineView[];
      entries: Array<{ id: string; date: string; amount: number; description: string }>;
      matched: Array<{ lineKey: string; entryId: string }>;
      nearMisses: Array<{ lineKey: string; entryId: string }>;
      statementOnly: string[];
      entriesOnly: string[];
      periodStart: string;
      periodEnd: string;
      suggestedOpening: string | null;
    }
  | { ok: false; error: string }
  | undefined;

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function previewStatement(
  _prev: StatementPreviewState,
  formData: FormData,
): Promise<StatementPreviewState> {
  return withFinanceUser<StatementPreviewState>(async (userId) => {
    const accountId = String(formData.get("accountId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Pick the statement file first (CSV or PDF)." };
    }
    if (file.size > 10_000_000) return { ok: false, error: "That file is over 10MB." };
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const rows = isPdf
      ? parseStatementPdf({
          fileName: file.name,
          mimeType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        }).rows
      : parseTransactionsCsv(await file.text()).rows;
    if (rows.length === 0) {
      return {
        ok: false,
        error: isPdf
          ? "Couldn't read transactions from that PDF. Try the CSV download from your bank."
          : "Couldn't find transactions. The CSV needs Date, Amount (or Debit/Credit) and Description columns.",
      };
    }
    const preview = await financeService.previewStatementCheck(userId, accountId, rows);
    return {
      ok: true,
      accountId,
      kind: preview.account.kind,
      lines: preview.lines.map((l) => ({ key: l.key, date: l.date.toISOString(), amount: l.amount, description: l.description })),
      entries: preview.entries.map((e) => ({ id: e.id, date: e.date.toISOString(), amount: e.amount, description: e.description })),
      matched: preview.match.matched,
      nearMisses: preview.match.nearMisses,
      statementOnly: preview.match.statementOnly,
      entriesOnly: preview.match.entriesOnly,
      periodStart: toDateKey(preview.periodStart),
      periodEnd: toDateKey(preview.periodEnd),
      suggestedOpening:
        preview.suggestedOpeningCents == null ? null : (preview.suggestedOpeningCents / 100).toFixed(2),
    };
  }, "Could not read that statement.");
}

const lineSchema = z.object({
  key: z.string().min(1).max(64),
  date: z.string().datetime({ offset: true }),
  amount: z.number().int(),
  description: z.string().max(200),
});

const commitSchema = z.object({
  accountId: z.string().min(1),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  opening: z.string(),
  closing: z.string(),
  matches: z.array(z.object({ entryId: z.string().min(1), line: lineSchema })).max(2000),
  additions: z.array(lineSchema).max(2000),
  notOnStatement: z.array(z.string().min(1)).max(2000),
  allowAdjustment: z.boolean(),
});

export type CommitStatementResult =
  | { ok: true; differenceCents: number }
  | { ok: false; error: string };

export async function commitStatement(payload: z.input<typeof commitSchema>): Promise<CommitStatementResult> {
  return withFinanceUser<CommitStatementResult>(async (userId) => {
    const input = commitSchema.parse(payload);
    const toLine = (l: z.infer<typeof lineSchema>) => ({ ...l, date: new Date(l.date) });
    const result = await financeService.commitStatementCheck(userId, {
      accountId: input.accountId,
      periodStart: parseDateOnly(input.periodStart),
      periodEnd: parseDateOnly(input.periodEnd),
      openingCents: parseCurrencyToCents(input.opening),
      closingCents: parseCurrencyToCents(input.closing),
      matches: input.matches.map((m) => ({ entryId: m.entryId, line: toLine(m.line) })),
      additions: input.additions.map(toLine),
      notOnStatement: input.notOnStatement,
      allowAdjustment: input.allowAdjustment,
    });
    revalidateFinance();
    return { ok: true, differenceCents: result.differenceCents };
  }, "Could not finish the check.");
}

export type ShortcutKeyState = { ok: true; key: string } | { ok: false; error: string } | undefined;

/** A new personal key for the iPhone Shortcut; older keys stop working. */
export async function createFinanceShortcutKey(): Promise<ShortcutKeyState> {
  return withFinanceUser<ShortcutKeyState>(async () => {
    const person = currentActorUserId();
    if (!person) throw new Error("Not signed in.");
    return { ok: true, key: await financeService.createShortcutKey(person) };
  }, "Could not make a key.");
}

// ── Paychecks, the salary budget, set-aside pots ─────────────────────────

const paychecksSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(40),
      role: z.enum(["live", "invest"]),
      perCheck: z.string().max(40),
    }),
  )
  .max(6);

export async function saveFinancePaychecks(
  input: Array<{ name: string; role: "live" | "invest"; perCheck: string }>,
) {
  return withFinanceUser(async (userId) => {
    const rows = paychecksSchema.parse(input).filter((p) => p.perCheck.trim() !== "");
    const paychecks = rows.map((p) => {
      let cents: number;
      try {
        cents = Math.abs(parseCurrencyToCents(p.perCheck));
      } catch {
        throw new Error(`"${p.perCheck}" isn't an amount. Use a number like 3117.20.`);
      }
      return { name: p.name, role: p.role, perCheckCents: cents };
    });
    await financeService.savePaychecks(userId, paychecks);
    revalidateFinance();
    return { ok: true as const };
  }, "Could not save the paychecks.");
}

const limitsSchema = z
  .array(z.object({ category: z.string().trim().min(1).max(40), cents: z.number().int().positive() }))
  .max(60);

/** "Use these limits": the suggested category limits, plus the flexible total for pacing. */
export async function applySuggestedBudget(input: {
  limits: Array<{ category: string; cents: number }>;
  flexibleCents: number | null;
}) {
  return withFinanceUser(async (userId) => {
    const limits = limitsSchema.parse(input.limits);
    await financeService.saveBudgets(
      userId,
      limits.map((l) => ({ category: l.category, monthlyLimitCents: l.cents })),
    );
    if (input.flexibleCents && Number.isInteger(input.flexibleCents) && input.flexibleCents > 0) {
      await financeService.saveBudget(userId, { category: FLEXIBLE_BUDGET_KEY, monthlyLimitCents: input.flexibleCents });
    }
    revalidateFinance();
    return { ok: true as const, count: limits.length };
  }, "Could not save the budget.");
}

export async function setAsideMoney(input: { potId: string; amount: string }) {
  return withFinanceUser(async (userId) => {
    let cents: number;
    try {
      cents = parseCurrencyToCents(input.amount);
    } catch {
      throw new Error(`"${input.amount}" isn't an amount. Use a number like 200.`);
    }
    await financeService.setAsideToPot(userId, z.string().min(1).parse(input.potId), cents);
    revalidateFinance();
    return { ok: true as const };
  }, "Could not set the money aside.");
}

export async function setFinanceEntryPot(entryId: string, potId: string | null) {
  return withFinanceUser(async (userId) => {
    await financeService.setEntryPot(userId, z.string().min(1).parse(entryId), potId ? z.string().min(1).parse(potId) : null);
    revalidateFinance();
    return { ok: true as const };
  }, "Could not update the entry.");
}

export async function createFinancePot(input: {
  name: string;
  target: string;
  monthly: string;
  targetDate: string;
  emergency?: boolean;
}) {
  return withFinanceUser(async (userId) => {
    await financeService.saveGoal(userId, {
      name: input.name,
      owner: "shared",
      category: input.emergency ? "emergency_fund" : "general",
      targetAmount: input.target,
      currentAmount: "0",
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(input.targetDate) ? input.targetDate : "",
      monthlyContribution: input.monthly,
      status: "active",
      notes: "",
    });
    revalidateFinance();
    return { ok: true as const };
  }, "Could not create the pot.");
}
