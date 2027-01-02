"use client";

import { useState, useTransition } from "react";
import Link from "@/components/app-link";
import { useRouter } from "next/navigation";
import { NOW_LIMIT, formatBudgetMinutes } from "@/lib/projects";
import { saveSeasonAction, seasonCallAction } from "../season-actions";

export type SeasonNowRow = {
  id: string;
  name: string;
  nextAction: string | null;
  minutes: number;
  /** Weekly budget × weeks in the season, or null. */
  budgetMinutes: number | null;
};

export type SeasonCandidate = {
  id: string;
  name: string;
  where: string;
  note: string | null;
  due: boolean;
};

function Card({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section
      className="rounded-md border p-4 sm:p-5"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-[1rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
          {title}
        </h2>
        {aside ? (
          <span className="text-[0.8rem]" style={{ color: "var(--text-faint)" }}>
            {aside}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function SeasonWrap({
  nowRows,
  candidates,
  freeSlots,
  formMode,
  suggestedName,
  suggestedStart,
  suggestedEnd,
  lookAgainDefault,
}: {
  nowRows: SeasonNowRow[];
  candidates: SeasonCandidate[];
  freeSlots: number;
  formMode: "set" | "edit" | "next";
  suggestedName: string;
  suggestedStart: string;
  suggestedEnd: string;
  lookAgainDefault: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [parking, setParking] = useState<string | null>(null);

  function call(projectId: string, choice: "finish" | "park" | "now" | "ongoing", lookAgain?: string) {
    setError(null);
    startTransition(async () => {
      const result = await seasonCallAction({ projectId, call: choice, lookAgain });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setParking(null);
      router.refresh();
    });
  }

  function saveSeason(form: HTMLFormElement) {
    const read = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";
    setError(null);
    startTransition(async () => {
      const result = await saveSeasonAction({ name: read("name"), start: read("start"), end: read("end") });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-5" style={{ opacity: pending ? 0.7 : 1 }}>
      {error ? (
        <p className="rounded-md px-3 py-2 text-[0.875rem]" style={{ color: "#ef4444", background: "var(--bg-tint)" }} role="alert">
          {error}
        </p>
      ) : null}

      <Card title="In Now" aside={`${nowRows.length} of ${NOW_LIMIT}`}>
        {nowRows.length === 0 ? (
          <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Nothing in Now. Pick up to three below.
          </p>
        ) : (
          <ul className="space-y-4">
            {nowRows.map((row) => (
              <li key={row.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    href={`/app/projects/${row.id}`}
                    className="min-w-0 truncate text-[0.9375rem] font-semibold hover:underline"
                    style={{ color: "var(--text)" }}
                  >
                    {row.name}
                  </Link>
                  <span className="shrink-0 text-[0.8rem] tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {formatBudgetMinutes(row.minutes)}
                    {row.budgetMinutes ? ` of ${formatBudgetMinutes(row.budgetMinutes)} this season` : " this season"}
                  </span>
                </div>
                {row.nextAction ? (
                  <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                    ▸ {row.nextAction}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className="btn-ghost" disabled={pending} onClick={() => call(row.id, "finish")}>
                    Finished
                  </button>
                  <button type="button" className="btn-ghost" disabled={pending} onClick={() => setParking(row.id)}>
                    Park
                  </button>
                  <button type="button" className="btn-ghost" disabled={pending} onClick={() => call(row.id, "ongoing")}>
                    Make ongoing
                  </button>
                  <span className="self-center text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                    or leave it to keep it next season
                  </span>
                </div>
                {parking === row.id ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const value = (event.currentTarget.elements.namedItem("lookAgain") as HTMLInputElement).value;
                      call(row.id, "park", value || undefined);
                    }}
                  >
                    <label className="text-[0.8rem]" style={{ color: "var(--text-muted)" }} htmlFor={`look-${row.id}`}>
                      Look again on
                    </label>
                    <input id={`look-${row.id}`} name="lookAgain" type="date" className="field w-auto" defaultValue={lookAgainDefault} />
                    <button type="submit" className="btn-ink" disabled={pending}>
                      Park it
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => setParking(null)}>
                      Cancel
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {candidates.length > 0 ? (
        <Card title="Could come into Now" aside={freeSlots > 0 ? `${freeSlots} ${freeSlots === 1 ? "slot" : "slots"} free` : "Now is full"}>
          <ul className="space-y-2">
            {candidates.map((candidate) => (
              <li key={candidate.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[0.9rem]" style={{ color: "var(--text)" }}>
                    {candidate.name}
                  </p>
                  <p className="text-[0.75rem]" style={{ color: candidate.due ? "var(--accent)" : "var(--text-faint)" }}>
                    {[candidate.where, candidate.note].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-ghost shrink-0"
                  disabled={pending || freeSlots === 0}
                  onClick={() => call(candidate.id, "now")}
                >
                  Move to Now
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title={formMode === "next" ? "Next season" : formMode === "edit" ? "Change this season" : "Set the season"}>
        <form
          key={`${formMode}-${suggestedStart}-${suggestedEnd}`}
          className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            saveSeason(event.currentTarget);
          }}
        >
          <div className="space-y-1.5">
            <label className="block text-[0.75rem] font-medium" style={{ color: "var(--text-muted)" }} htmlFor="season-name">
              Name
            </label>
            <input id="season-name" name="name" className="field" maxLength={60} defaultValue={suggestedName} placeholder="Landing at Skydio" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[0.75rem] font-medium" style={{ color: "var(--text-muted)" }} htmlFor="season-start">
              Starts
            </label>
            <input id="season-start" name="start" type="date" className="field" defaultValue={suggestedStart} />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[0.75rem] font-medium" style={{ color: "var(--text-muted)" }} htmlFor="season-end">
              Ends
            </label>
            <input id="season-end" name="end" type="date" className="field" defaultValue={suggestedEnd} />
          </div>
          <button type="submit" className="btn-ink" disabled={pending}>
            {formMode === "next" ? "Start it" : "Save"}
          </button>
        </form>
      </Card>
    </div>
  );
}
