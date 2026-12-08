"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  addGiftAction,
  markGiftBoughtAction,
  removeGiftAction,
  setOccasionBudgetAction,
  unmarkGiftBoughtAction,
} from "../people-actions";

type GiftView = { id: string; idea: string; priceCents: number | null; status: "idea" | "bought" };
type OccasionView = {
  key: string;
  name: string;
  budgetCents: number | null;
  plannedCents: number;
  boughtCents: number;
  giftCount: number;
  boughtCount: number;
  people: Array<{ personId: string; personName: string; gifts: GiftView[] }>;
};
type PersonOption = { id: string; name: string; ideas: string[] };

function dollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

function priceInput(cents: number | null): string {
  return cents ? (cents / 100).toFixed(cents % 100 ? 2 : 0) : "";
}

export function GiftsBoard({
  occasions,
  people,
  defaultOccasion,
  defaultPersonId,
  canSendToMoney,
}: {
  occasions: OccasionView[];
  people: PersonOption[];
  defaultOccasion: string;
  defaultPersonId: string | null;
  canSendToMoney: boolean;
}) {
  return (
    <div className="space-y-6">
      <AddGiftForm
        occasions={occasions.map((occasion) => occasion.name)}
        people={people}
        defaultOccasion={defaultOccasion}
        defaultPersonId={defaultPersonId}
      />
      {occasions.length === 0 ? (
        <p className="text-[0.875rem]" style={{ color: "var(--text-faint)" }}>
          No gift lists yet. Add a gift above, for example “Christmas 2026”, and the list starts there.
        </p>
      ) : (
        occasions.map((occasion) => (
          <OccasionSection key={occasion.key} occasion={occasion} canSendToMoney={canSendToMoney} />
        ))
      )}
    </div>
  );
}

function AddGiftForm({
  occasions,
  people,
  defaultOccasion,
  defaultPersonId,
}: {
  occasions: string[];
  people: PersonOption[];
  defaultOccasion: string;
  defaultPersonId: string | null;
}) {
  const [occasion, setOccasion] = useState(defaultOccasion);
  const [personId, setPersonId] = useState(defaultPersonId ?? "");
  const [idea, setIdea] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const person = people.find((p) => p.id === personId) ?? null;

  if (people.length === 0) {
    return (
      <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
        Add people to your Rolodex first.{" "}
        <Link href="/app/rolodex/new" className="underline underline-offset-4">
          Add someone
        </Link>
      </p>
    );
  }

  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSaved(null);
        run(async () => {
          const result = await addGiftAction({ occasion, personId, idea, price });
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSaved(`Added for ${person?.name ?? "them"}.`);
          setIdea("");
          setPrice("");
        });
      }}
    >
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
        Add a gift
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            Occasion
          </span>
          <input
            className="field w-full"
            list="gift-occasions"
            value={occasion}
            onChange={(event) => setOccasion(event.target.value)}
            placeholder="Christmas 2026"
            required
          />
          <datalist id="gift-occasions">
            {occasions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1">
          <span className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
            For
          </span>
          <select className="field w-full" value={personId} onChange={(event) => setPersonId(event.target.value)} required>
            <option value="">Pick someone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {person && person.ideas.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Their ideas:
          </span>
          {person.ideas.map((saved) => (
            <button key={saved} type="button" className="chip" onClick={() => setIdea(saved)}>
              🎁 {saved}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <input
          className="field w-full"
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          placeholder="What is it?"
          aria-label="Gift"
          required
        />
        <input
          className="field w-full"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          placeholder="$ price"
          aria-label="Price"
          inputMode="decimal"
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p
          className="text-[0.75rem]"
          style={{ color: error ? "var(--attention)" : "var(--text-faint)" }}
          role={error ? "alert" : undefined}
        >
          {error ?? saved ?? "Price is optional."}
        </p>
        <button type="submit" className="btn-ink shrink-0" disabled={pending}>
          {pending ? "Adding…" : "Add gift"}
        </button>
      </div>
    </form>
  );
}

function OccasionSection({ occasion, canSendToMoney }: { occasion: OccasionView; canSendToMoney: boolean }) {
  const [editingBudget, setEditingBudget] = useState(false);
  const [budget, setBudget] = useState(priceInput(occasion.budgetCents));
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const over = occasion.budgetCents !== null && occasion.plannedCents > occasion.budgetCents;

  return (
    <section
      id={`occasion-${occasion.key}`}
      aria-label={occasion.name}
      className="space-y-3 rounded-lg border p-4"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[1.0625rem] font-semibold" style={{ color: "var(--text)" }}>
          {occasion.name}
        </h2>
        <p className="text-[0.8125rem] tabular-nums" style={{ color: over ? "var(--attention)" : "var(--text-muted)" }}>
          {occasion.budgetCents !== null
            ? `${dollars(occasion.plannedCents)} of ${dollars(occasion.budgetCents)}`
            : occasion.plannedCents > 0
              ? `${dollars(occasion.plannedCents)} planned`
              : "No prices yet"}
          {" · "}
          {occasion.boughtCount} of {occasion.giftCount} bought
        </p>
      </div>

      {editingBudget ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            run(async () => {
              const result = await setOccasionBudgetAction(occasion.name, budget);
              if (!result.ok) setError(result.error);
              else setEditingBudget(false);
            });
          }}
        >
          <input
            className="field w-28"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            placeholder="$ budget"
            aria-label="Budget"
            inputMode="decimal"
            autoFocus
          />
          <button type="submit" className="btn-ink" disabled={pending}>
            Save
          </button>
          <button type="button" className="btn-ghost" onClick={() => setEditingBudget(false)}>
            Cancel
          </button>
          {error ? (
            <span role="alert" className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
              {error}
            </span>
          ) : null}
        </form>
      ) : (
        <button
          type="button"
          className="text-[0.75rem] underline underline-offset-4"
          style={{ color: "var(--text-faint)" }}
          onClick={() => setEditingBudget(true)}
        >
          {occasion.budgetCents !== null ? "Change budget" : "Set a budget"}
        </button>
      )}

      <ul className="space-y-3">
        {occasion.people.map((person) => (
          <li key={person.personId}>
            <Link
              href={`/app/rolodex/${person.personId}`}
              className="text-[0.8125rem] font-semibold hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              {person.personName}
            </Link>
            <ul className="mt-1 space-y-1">
              {person.gifts.map((gift) => (
                <GiftRow key={gift.id} gift={gift} canSendToMoney={canSendToMoney} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GiftRow({ gift, canSendToMoney }: { gift: GiftView; canSendToMoney: boolean }) {
  const [buying, setBuying] = useState(false);
  const [price, setPrice] = useState(priceInput(gift.priceCents));
  const [toMoney, setToMoney] = useState(canSendToMoney);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const bought = gift.status === "bought";

  return (
    <li className="rounded-md px-3 py-2" style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}>
      <div className="flex items-center gap-2">
        <span aria-hidden className="w-4 shrink-0 text-center" style={{ color: bought ? "var(--positive)" : "var(--text-faint)" }}>
          {bought ? "✓" : "🎁"}
        </span>
        <span
          className="min-w-0 flex-1 text-[0.9rem]"
          style={{ color: bought ? "var(--text-muted)" : "var(--text)", textDecoration: bought ? "line-through" : undefined }}
        >
          {gift.idea}
        </span>
        {gift.priceCents ? (
          <span className="shrink-0 text-[0.8125rem] tabular-nums" style={{ color: "var(--text-muted)" }}>
            {dollars(gift.priceCents)}
          </span>
        ) : null}
        {bought ? (
          <button
            type="button"
            className="btn-ghost shrink-0 px-2 text-[0.75rem]"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const result = await unmarkGiftBoughtAction(gift.id);
                if (!result.ok) setError(result.error);
              })
            }
          >
            Undo
          </button>
        ) : (
          <button type="button" className="btn-ghost shrink-0 px-2 text-[0.75rem]" onClick={() => setBuying((v) => !v)}>
            Bought
          </button>
        )}
        <button
          type="button"
          aria-label={`Remove ${gift.idea}`}
          className="btn-ghost shrink-0 px-2 text-[0.75rem]"
          style={{ color: "var(--text-faint)" }}
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await removeGiftAction(gift.id);
              if (!result.ok) setError(result.error);
            })
          }
        >
          ✕
        </button>
      </div>
      {buying && !bought ? (
        <form
          className="mt-2 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            run(async () => {
              const result = await markGiftBoughtAction(gift.id, { price, toMoney: canSendToMoney && toMoney });
              if (!result.ok) {
                setError(result.error);
                return;
              }
              setBuying(false);
              setNote(result.suggested ? "Sent to Money → Needs you." : null);
            });
          }}
        >
          <div className="flex items-center gap-2">
            <input
              className="field w-28"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="$ paid"
              aria-label="Price paid"
              inputMode="decimal"
              autoFocus
            />
            <button type="submit" className="btn-ink" disabled={pending}>
              {pending ? "Saving…" : "Mark bought"}
            </button>
          </div>
          {canSendToMoney ? (
            <label className="flex items-start gap-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              <input type="checkbox" checked={toMoney} onChange={(event) => setToMoney(event.target.checked)} />
              <span>
                Add it to Money for approval (category Gifts). Anyone who shares Money with you can see it there.
              </span>
            </label>
          ) : null}
        </form>
      ) : null}
      {error || note ? (
        <p
          className="mt-1 text-[0.75rem]"
          role={error ? "alert" : undefined}
          style={{ color: error ? "var(--attention)" : "var(--text-faint)" }}
        >
          {error ?? note}
        </p>
      ) : null}
    </li>
  );
}
