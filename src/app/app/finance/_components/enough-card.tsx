"use client";

// "Enough" on Money → Plan: the floor (security) and the runway (a year of
// the startup), each against today's net worth. Rules in
// src/lib/finance-enough.ts. Amounts accept shorthand like 150k or 1.2M.

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { formatEnoughCents, SPEND_MULTIPLE, type EnoughView } from "@/lib/finance-enough";
import { saveEnough } from "../actions";
import { SectionLabel } from "@/components/ui";

export type EnoughFields = {
  downPayment: string;
  yearlySpend: string;
  familySupportYearly: string;
  founderMonthly: string;
  partnerMonthly: string;
  companyMonthly: string;
};

const FIELDS: Array<{ key: keyof EnoughFields; label: string; hint: string; group: "floor" | "runway" }> = [
  { key: "downPayment", label: "Home down payment", hint: "e.g. 200k", group: "floor" },
  { key: "yearlySpend", label: "Yearly spending", hint: "what life costs a year", group: "floor" },
  { key: "familySupportYearly", label: "Family support a year", hint: "helping parents, siblings", group: "floor" },
  { key: "founderMonthly", label: "Your monthly needs", hint: "to live without a job", group: "runway" },
  { key: "partnerMonthly", label: "Co-founder's monthly needs", hint: "same for them", group: "runway" },
  { key: "companyMonthly", label: "Company running costs a month", hint: "tools, servers, parts", group: "runway" },
];

function Meter({ share, label }: { share: number; label: string }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      className="mt-2 h-1.5 overflow-hidden rounded-full"
      style={{ background: "var(--border-faint)" }}
    >
      <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: "var(--accent-strong)" }} />
    </div>
  );
}

export function EnoughCard({
  view,
  initial,
  suggestedYearlySpend,
  why,
}: {
  view: EnoughView | null;
  initial: EnoughFields;
  suggestedYearlySpend: string | null;
  /** The research behind the floor. */
  why?: ReactNode;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState<EnoughFields>(() => ({
    ...initial,
    yearlySpend: initial.yearlySpend || suggestedYearlySpend || "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    setBusy(true);
    setError(null);
    void saveEnough(fields).then((result) => {
      setBusy(false);
      if (result && !result.ok) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  };

  return (
    <div data-testid="enough-card">
      {view ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <SectionLabel>
              The floor
            </SectionLabel>
            <p className="mt-1 text-[1.5rem] font-semibold tabular" style={{ color: "var(--text)" }} data-testid="enough-floor">
              {formatEnoughCents(view.floorCents)}
            </p>
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              Down payment + {SPEND_MULTIPLE}× a year of spending and family help
            </p>
            <Meter share={view.floorShare} label="Floor covered" />
            <p className="mt-1.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {view.floorLine}
            </p>
            {view.longFloorCents !== null ? (
              <p className="mt-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }} data-testid="enough-long">
                {SPEND_MULTIPLE}× is meant to last 30 years. For 40 or more, plan on {formatEnoughCents(view.longFloorCents)}.
              </p>
            ) : null}
            {why}
          </div>
          <div>
            <SectionLabel>
              A year of runway
            </SectionLabel>
            <p className="mt-1 text-[1.5rem] font-semibold tabular" style={{ color: "var(--text)" }} data-testid="enough-runway">
              {formatEnoughCents(view.runwayCents)}
            </p>
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              12 months of both founders plus the company
            </p>
            <Meter share={view.runwayShare} label="Runway covered" />
            <p className="mt-1.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {view.runwayLine}
            </p>
          </div>
          <p className="text-[0.75rem] sm:col-span-2" style={{ color: "var(--text-faint)" }}>
            Measured against today&apos;s net worth of {formatEnoughCents(Math.max(0, view.netWorthCents))}. Funding or revenue
            can cover the runway too; this is the number to raise or save.
          </p>
        </div>
      ) : null}

      {editing ? (
        <div className="mt-4 space-y-4">
          {(["floor", "runway"] as const).map((group) => (
            <fieldset key={group} className="grid gap-3 sm:grid-cols-3">
              <legend className="mb-1 text-[0.8rem] font-medium" style={{ color: "var(--text-muted)" }}>
                {group === "floor" ? "The floor: what security costs" : "The runway: a year without job salaries"}
              </legend>
              {FIELDS.filter((f) => f.group === group).map((f) => (
                <label key={f.key} className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  {f.label}
                  <input
                    className="field mt-1 w-full tabular"
                    inputMode="decimal"
                    placeholder={f.hint}
                    value={fields[f.key]}
                    onChange={(event) => setFields({ ...fields, [f.key]: event.target.value })}
                    data-testid={`enough-${f.key}`}
                  />
                </label>
              ))}
            </fieldset>
          ))}
          {suggestedYearlySpend && !initial.yearlySpend ? (
            <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
              Yearly spending starts from your bills, yearly costs and spending money. Change it if it&apos;s off.
            </p>
          ) : null}
          <div className="flex items-center gap-3">
            <button type="button" className="btn-ink" onClick={save} disabled={busy} data-testid="enough-save">
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </button>
            {error ? (
              <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
                {error}
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={view ? "mt-3 text-[0.8125rem] font-medium" : "btn-ghost"}
          style={view ? { color: "var(--text-faint)" } : undefined}
          onClick={() => setEditing(true)}
          data-testid="enough-edit"
        >
          {view ? "Change the numbers" : "Set your numbers"}
        </button>
      )}
    </div>
  );
}
