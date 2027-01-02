"use client";

// The money ladder on Money → Plan: the next step in large type, the eight
// rungs under it, and a short form for what balances can't show (match, card
// debt, HSA, Roth IRAs, 401(k) max). Rules in src/lib/finance-ladder.ts.

import Link from "@/components/app-link";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { SegmentedButtons } from "@/components/ui";
import { enoughFieldText } from "@/lib/finance-enough";
import type { LadderAnswer, LadderPerson, LadderView, Rung } from "@/lib/finance-ladder";
import { formatUSDFromCents } from "@/lib/money";
import { saveLadder } from "../actions";

const STATUS_WORD: Record<Rung["status"], string> = {
  done: "Done",
  todo: "Not yet",
  ask: "Needs an answer",
  skip: "Doesn't apply",
};

function Marker({ rung, current }: { rung: Rung; current: boolean }) {
  const done = rung.status === "done";
  return (
    <span
      aria-hidden
      className="tabular mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold"
      style={
        done
          ? { background: "var(--positive)", color: "var(--bg-page)" }
          : current
            ? { background: "var(--accent-strong)", color: "var(--bg-page)" }
            : { border: "1px solid var(--border-soft)", color: "var(--text-faint)" }
      }
    >
      {done ? "✓" : rung.status === "skip" ? "–" : rung.step}
    </span>
  );
}

function RungRow({ rung, current }: { rung: Rung; current: boolean }) {
  const p = rung.progress;
  const share = p && p.targetCents > 0 ? Math.min(1, p.haveCents / p.targetCents) : 0;
  return (
    <li
      className="flex gap-3 rounded-md px-3 py-2.5"
      style={current ? { background: "var(--bg-tint)" } : undefined}
      aria-current={current ? "step" : undefined}
      data-testid={`rung-${rung.id}`}
      data-status={rung.status}
    >
      <Marker rung={rung} current={current} />
      <div className="min-w-0 flex-1">
        <p className="text-[0.875rem] font-medium" style={{ color: rung.status === "skip" ? "var(--text-faint)" : "var(--text)" }}>
          {rung.title}
          <span className="sr-only">: {STATUS_WORD[rung.status]}</span>
        </p>
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {rung.line}
        </p>
        {p && rung.status === "todo" ? (
          <div
            role="meter"
            aria-label={`${rung.title} saved`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
            className="mt-2 h-1.5 overflow-hidden rounded-full"
            style={{ background: "var(--bg-tint-strong)" }}
          >
            <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: "var(--accent-strong)" }} />
          </div>
        ) : null}
        {current && rung.note ? (
          <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {rung.note}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function MoneyLadderCard({
  view,
  asOf,
  why,
}: {
  view: LadderView;
  asOf: string | null;
  /** The reason behind the current step. */
  why?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div data-testid="money-ladder">
      <p className="text-[1.25rem] font-semibold" style={{ color: "var(--text)" }} data-testid="ladder-headline">
        {view.headline}
      </p>
      {asOf ? (
        <p className="mt-1 text-[0.8125rem]" style={{ color: "var(--attention)" }} data-testid="ladder-stale">
          Some balances here are from {asOf}, so steps 1 and 4 may be off.{" "}
          <Link href="/app/finance/catch-up" className="underline">
            Update balances
          </Link>
        </p>
      ) : null}
      <ol className="-mx-3 mt-3 space-y-0.5">
        {view.rungs.map((r) => (
          <RungRow key={r.id} rung={r} current={r.id === view.current.id} />
        ))}
      </ol>
      {editing ? (
        <LadderForm view={view} onClose={() => setEditing(false)} />
      ) : (
        <button
          type="button"
          className={`mt-3 ${view.answered ? "btn-ghost" : "btn-ink"}`}
          onClick={() => setEditing(true)}
          data-testid="ladder-edit"
        >
          {view.answered ? "Change answers" : "Answer the questions"}
        </button>
      )}
      {why}
      <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        This is the usual order, not personal tax advice. Limits are for people under 50.
      </p>
    </div>
  );
}

type Pick = Exclude<LadderAnswer, null>;

function Question({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: LadderAnswer;
  options: Array<{ value: Pick; label: string }>;
  onChange: (value: Pick) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="text-[0.8125rem]" style={{ color: "var(--text)" }}>
        {label}
      </span>
      <SegmentedButtons<string>
        aria-label={label}
        value={value ?? ""}
        onChange={(v) => onChange(v as Pick)}
        options={options}
        className="self-start sm:self-auto"
      />
    </div>
  );
}

function LadderForm({ view, onClose }: { view: LadderView; onClose: () => void }) {
  const router = useRouter();
  const { answers } = view;
  const [mustPay, setMustPay] = useState(enoughFieldText(answers.mustPayCents));
  const [debt, setDebt] = useState(answers.debt);
  const [debtAmount, setDebtAmount] = useState(enoughFieldText(answers.debtCents));
  const [hsa, setHsa] = useState(answers.hsa);
  // Always room for two, so a partner without a login can be added by name.
  const [people, setPeople] = useState<LadderPerson[]>(() => [
    ...answers.people,
    ...Array.from({ length: Math.max(0, 2 - answers.people.length) }, () => ({ name: "", match: null, roth: null, k401: null })),
  ]);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<LadderPerson>) =>
    setPeople(people.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  return (
    <form
      className="mt-4 space-y-5 border-t pt-4"
      style={{ borderColor: "var(--border-soft)" }}
      data-testid="ladder-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (people.some((p) => !p.name.trim() && (p.match || p.roth || p.k401))) {
          setError("Add a name for the second person.");
          return;
        }
        start(async () => {
          const r = await saveLadder({ mustPay, debt, debtAmount, hsa, people });
          if (r && !r.ok) {
            setError(r.error);
            return;
          }
          onClose();
          router.refresh();
        });
      }}
    >
      <label className="block text-[0.8125rem]" style={{ color: "var(--text)" }}>
        Must-pay costs a month
        <input
          className="field mt-1 block w-[10rem] tabular"
          inputMode="decimal"
          value={mustPay}
          placeholder={view.mustPayEstimated && view.mustPayCents ? enoughFieldText(view.mustPayCents) : "e.g. 5000"}
          onChange={(e) => setMustPay(e.target.value)}
          data-testid="ladder-must-pay"
        />
        <span className="mt-1 block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Housing, utilities, groceries, insurance, car, phone. Not eating out or trips.
          {view.mustPayEstimated && view.mustPayCents
            ? ` Leave it blank to use ${formatUSDFromCents(view.mustPayCents, { maximumFractionDigits: 0 })}, from your bills and recent spending.`
            : ""}
        </span>
      </label>

      <div className="space-y-3">
        <Question
          label="Every card paid in full, no debt above about 8%?"
          value={debt}
          options={[
            { value: "done", label: "Yes" },
            { value: "todo", label: "No" },
          ]}
          onChange={setDebt}
        />
        {debt === "todo" ? (
          <label className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            How much is left to pay off
            <input
              className="field mt-1 block w-[10rem] tabular"
              inputMode="decimal"
              value={debtAmount}
              placeholder="e.g. 2500"
              onChange={(e) => setDebtAmount(e.target.value)}
            />
          </label>
        ) : null}
        <Question
          label="Health savings account (HSA)"
          value={hsa}
          options={[
            { value: "none", label: "No HSA plan" },
            { value: "todo", label: "Not full" },
            { value: "done", label: "Full this year" },
          ]}
          onChange={setHsa}
        />
      </div>

      {people.map((p, i) => (
        <fieldset key={i} className="space-y-3" data-testid={`ladder-person-${i}`}>
          <label className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {i === 0 ? "First person" : "Second person"}
            <input
              className="field mt-1 block w-[10rem]"
              value={p.name}
              maxLength={40}
              placeholder="Name"
              onChange={(e) => set(i, { name: e.target.value })}
            />
          </label>
          <Question
            label="Whole 401(k) match from work"
            value={p.match}
            options={[
              { value: "done", label: "Getting it" },
              { value: "todo", label: "Not yet" },
              { value: "none", label: "No match" },
            ]}
            onChange={(match) => set(i, { match })}
          />
          <Question
            label="Roth IRA this year"
            value={p.roth}
            options={[
              { value: "done", label: "Full" },
              { value: "todo", label: "Not full" },
              { value: "none", label: "Not using one" },
            ]}
            onChange={(roth) => set(i, { roth })}
          />
          <Question
            label="401(k) at the yearly maximum"
            value={p.k401}
            options={[
              { value: "done", label: "Yes" },
              { value: "todo", label: "Not yet" },
              { value: "none", label: "No 401(k)" },
            ]}
            onChange={(k401) => set(i, { k401 })}
          />
        </fieldset>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-ink" disabled={pending} data-testid="ladder-save">
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-ghost" onClick={onClose} disabled={pending}>
          Cancel
        </button>
        {error ? (
          <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
