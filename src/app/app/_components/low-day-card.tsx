"use client";

// Low-day mode on Today (rules in src/lib/low-day.ts). When today is a low
// day this card leads the page: four small steps, one must-do, and one rest
// idea from the rest menu. Finishing the list counts as a full day. "Back to
// a full day" undoes it. The offer after a short night lives in the For you
// list (LowDayOffer); a quiet one-line switch sits under the plan for any
// other rough day. No transition wraps the refresh (on the hub that left
// buttons stuck).

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Quote, TaskMeta, TaskRow } from "@/components/ui";
import type { ActionQuote } from "@/lib/action-quotes";
import { LOW_DAY_STEPS } from "@/lib/low-day";
import { setLowDayAction, setLowDayStepAction, setRestMenuAction } from "../streak-actions";

export type LowDayCardView = {
  done: string[];
  mustDo: { id: string; title: string } | null;
  restMenu: string[];
  restPick: string | null;
  /** One kind line for the day (quoteForLowDay). */
  quote?: ActionQuote | null;
};

export function LowDayCard({ view }: { view: LowDayCardView }) {
  const router = useRouter();
  const [done, setDone] = useState<Set<string>>(() => new Set(view.done));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState(view.restMenu);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(view.restMenu.join("\n"));

  const complete = done.size === LOW_DAY_STEPS.length;

  const toggle = (step: string, value: boolean) => {
    const before = new Set(done);
    const next = new Set(done);
    if (value) next.add(step);
    else next.delete(step);
    setDone(next);
    setLowDayStepAction({ step, done: value })
      .then((result) => {
        if (!result.ok) {
          setDone(before);
          setNote(result.error);
        }
      })
      .catch(() => {
        setDone(before);
        setNote("Could not save that.");
      });
  };

  const backToFull = () => {
    setBusy(true);
    setLowDayAction(false)
      .then((result) => {
        setBusy(false);
        if (!result.ok) setNote(result.error);
        else router.refresh();
      })
      .catch(() => {
        setBusy(false);
        setNote("Could not switch back.");
      });
  };

  const saveMenu = () => {
    setBusy(true);
    setRestMenuAction(draft.split("\n"))
      .then((result) => {
        setBusy(false);
        if (!result.ok) {
          setNote(result.error);
          return;
        }
        setMenu(result.items);
        setDraft(result.items.join("\n"));
        setEditing(false);
      })
      .catch(() => {
        setBusy(false);
        setNote("Could not save the menu.");
      });
  };

  return (
    <section
      data-testid="low-day-card"
      className="fade-in rounded-lg border px-4 py-4"
      style={{
        background: "var(--accent-tint)",
        borderColor: "var(--accent-tint-strong)",
        borderLeft: "3px solid var(--accent)",
      }}
    >
      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider" style={{ color: "var(--accent-strong)" }}>
        Low day
      </p>
      <p className="mt-1 text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
        {complete ? "Done. That was the whole job today." : "Four small things. Doing them is the whole job."}
      </p>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {complete
          ? "Anything else is a bonus. Bed by 9 and tomorrow starts fresh."
          : "The full plan can wait. Finishing this list counts as a full day."}
      </p>
      {view.quote ? <Quote quote={view.quote} className="mt-2.5" testId="low-day-quote" /> : null}

      <ul className="mt-3 space-y-1">
        {LOW_DAY_STEPS.map((step) => {
          const checked = done.has(step.key);
          return (
            <TaskRow
              key={step.key}
              as="li"
              size="sm"
              className="py-1"
              done={checked}
              check={
                <input
                  id={`low-day-step-${step.key}`}
                  type="checkbox"
                  className="list-check"
                  checked={checked}
                  onChange={(event) => toggle(step.key, event.target.checked)}
                  data-testid={`low-day-step-${step.key}`}
                />
              }
              title={
                <label htmlFor={`low-day-step-${step.key}`} className="cursor-pointer">
                  {step.label}
                </label>
              }
              meta={step.hint ? <TaskMeta>{step.hint}</TaskMeta> : null}
            />
          );
        })}
      </ul>

      <div className="mt-3 space-y-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        <p>
          <span className="font-medium" style={{ color: "var(--text)" }}>
            One must-do:
          </span>{" "}
          {view.mustDo ? view.mustDo.title : "nothing in Today. Pick one, or skip it."}
        </p>
        {view.restPick ? (
          <p>
            <span className="font-medium" style={{ color: "var(--text)" }}>
              Rest you chose:
            </span>{" "}
            {view.restPick}
          </p>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-3 space-y-2">
          <label className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }} htmlFor="rest-menu">
            Rest that recharges you, one per line
          </label>
          <textarea
            id="rest-menu"
            className="field min-h-[7rem] w-full text-[0.8125rem]"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex gap-2">
            <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={saveMenu} disabled={busy}>
              Save menu
            </button>
            <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <details className="mt-2 text-[0.8125rem]">
          <summary className="cursor-pointer" style={{ color: "var(--text-muted)" }}>
            Your rest menu ({menu.length})
          </summary>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5" style={{ color: "var(--text-muted)" }}>
            {menu.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <button type="button" className="btn-ghost mt-1 h-8 px-2.5 text-[0.75rem]" onClick={() => setEditing(true)}>
            Edit menu
          </button>
        </details>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-ghost h-8 px-2.5 text-[0.75rem]"
          onClick={backToFull}
          disabled={busy}
          data-testid="low-day-off"
        >
          Back to a full day
        </button>
      </div>
      {note ? (
        <p className="mt-1.5 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </section>
  );
}

/** The For you row's body after a short night: say yes or "full day". */
export function LowDayOffer({ line, why }: { line: string; why?: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const choose = (on: boolean) => {
    setBusy(true);
    setLowDayAction(on)
      .then((result) => {
        setBusy(false);
        if (!result.ok) setNote(result.error);
        else router.refresh();
      })
      .catch(() => {
        setBusy(false);
        setNote("Could not save that.");
      });
  };
  return (
    <div className="space-y-2" data-testid="low-day-offer">
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        {`${line} Shower, coffee, one 25-minute block, a walk, one must-do. That's the day.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ink h-8 px-3 text-[0.75rem]" onClick={() => choose(true)} disabled={busy}>
          Make today a low day
        </button>
        <button type="button" className="btn-ghost h-8 px-2.5 text-[0.75rem]" onClick={() => choose(false)} disabled={busy}>
          I&apos;m good, full day
        </button>
      </div>
      {why}
      {note ? (
        <p className="text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** One quiet line under the plan for any other rough day. */
export function LowDaySwitch() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <p className="px-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
      Rough day?{" "}
      <button
        type="button"
        className="underline underline-offset-2 hover:opacity-80"
        style={{ color: "var(--text-muted)" }}
        disabled={busy}
        data-testid="low-day-switch"
        onClick={() => {
          setBusy(true);
          setLowDayAction(true)
            .then(() => router.refresh())
            .finally(() => setBusy(false));
        }}
      >
        Switch to a low day
      </button>
    </p>
  );
}
