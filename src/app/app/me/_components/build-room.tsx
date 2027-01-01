"use client";

// Two tabs on Mini Josh's page. Builds: what he makes from finished tasks,
// one at a time, by where he makes it. Shop: looks he can buy with parts
// (room things, clothes) and what he wears. Rules: src/lib/mini-me-earning.ts
// and mini-me-focus.ts; saving: ../actions.ts.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SectionLabel } from "@/components/ui";
import { PARTS, PLACE_LABEL, type BuildPlace, type EarningView } from "@/lib/mini-me-earning";
import { FIT_OF_ITEM, type FocusView, type WornFit } from "@/lib/mini-me-focus";
import { buyMiniItemAction, pickMiniBuildAction, setMiniStartAction, wearMiniFitAction, type MiniMeActionResult } from "../actions";

type ShopEntry = FocusView["shop"][number];

/** Run one of his actions, say what came of it and refresh the page. */
function useMiniAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const run = (fn: () => Promise<MiniMeActionResult>) => {
    setNote(null);
    startTransition(async () => {
      const result = await fn();
      setNote(result.ok ? result.note : result.error);
      if (result.ok) router.refresh();
    });
  };
  return { pending, note, run };
}

function Note({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }} role="status">
      {text}
    </p>
  );
}

const rowStyle = { borderColor: "var(--border-soft)" };

export function Builds({ earning }: { earning: EarningView }) {
  const { pending, note, run } = useMiniAction();
  const places: BuildPlace[] = ["flatpack", "printer", "woodshop"];
  return (
    <section className="space-y-5" data-testid="mini-builds">
      <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        Finished tasks build these, one at a time. A task is one step, two when it&apos;s one of your three for the day.
      </p>
      {places.map((place) => (
        <div key={place} className="space-y-2">
          <SectionLabel as="h2">{PLACE_LABEL[place]}</SectionLabel>
          <ul className="space-y-2">
            {earning.builds
              .filter((b) => b.place === place)
              .map((b) => {
                const on = earning.build?.key === b.key ? earning.build : null;
                return (
                  <li
                    key={b.key}
                    className="flex items-center gap-3 rounded-lg border px-3 py-2.5"
                    style={{ ...rowStyle, opacity: b.state === "locked" ? 0.55 : 1 }}
                    data-testid={`build-${b.key}`}
                    data-state={on ? "on" : b.state}
                  >
                    <span className="text-[1.25rem]" aria-hidden>
                      {b.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                        {b.short}
                      </span>
                      <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                        {b.state === "built" ? "Built" : on ? `${on.done} of ${b.steps} steps` : b.lockedBy ? `${b.steps} steps · ${b.lockedBy}` : `${b.steps} steps`}
                      </span>
                    </span>
                    {on ? (
                      <span className="text-[0.75rem] font-semibold" style={{ color: "#2f6b3a" }}>
                        {on.finished ? "Ready to open" : "Building now"}
                      </span>
                    ) : b.state === "open" && !earning.build ? (
                      <button type="button" className="btn-ghost text-[0.8125rem]" disabled={pending} onClick={() => run(() => pickMiniBuildAction(b.key))} data-testid={`pick-${b.key}`}>
                        Build this
                      </button>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      <Note text={note} />
    </section>
  );
}

export function Shop({ focus, fit }: { focus: FocusView; fit: WornFit }) {
  const { pending, note, run } = useMiniAction();
  const things = focus.shop.filter((item) => item.kind !== "fit");
  const fits = focus.shop.filter((item) => item.kind === "fit");

  const buyButton = (item: ShopEntry) => (
    <button
      type="button"
      className="btn-ghost self-start text-[0.75rem]"
      disabled={pending || !item.affordable}
      onClick={() => run(() => buyMiniItemAction(item.key))}
      data-testid={`buy-${item.key}`}
    >
      {item.affordable ? "Buy" : `${item.cost - focus.parts} more`} · ⚙️ {item.cost}
    </button>
  );
  const wearButton = (name: string) =>
    fit === name ? (
      <span className="text-[0.75rem] font-medium" style={{ color: "#2f6b3a" }}>
        Wearing
      </span>
    ) : (
      <button type="button" className="btn-ghost self-start text-[0.75rem]" disabled={pending} onClick={() => run(() => wearMiniFitAction(name))} data-testid={`wear-${name}`}>
        Wear
      </button>
    );
  const tile = (key: string, icon: string, name: string, blurb: string, foot: React.ReactNode) => (
    <li key={key} className="flex flex-col gap-1.5 rounded-lg border px-3 py-3" style={rowStyle} data-testid={`shop-${key}`}>
      <span className="text-[1.25rem]" aria-hidden>
        {icon}
      </span>
      <span className="text-[0.875rem] font-medium leading-tight" style={{ color: "var(--text)" }}>
        {name}
      </span>
      <span className="flex-1 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
        {blurb}
      </span>
      {foot}
    </li>
  );

  return (
    <section className="space-y-5" data-testid="mini-shop">
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <SectionLabel as="h2">For his place</SectionLabel>
          <span className="text-[1rem] font-semibold" style={{ color: "var(--text)" }} data-testid="focus-parts">
            ⚙️ {focus.parts} {focus.parts === 1 ? "part" : "parts"}
          </span>
        </div>
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Parts only buy looks. {PARTS.block} for each clean block and {PARTS.firstBlock} more for the first of the day, {PARTS.task} for a task, {PARTS.picked} for one of your three, {PARTS.habit} for a habit, {PARTS.green} for a green day. {PARTS.comeback} extra for the first clean block after two or more days off.
        </p>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {things.map((item) =>
          tile(item.key, item.icon, item.name, item.blurb, item.owned ? <span className="text-[0.75rem] font-medium" style={{ color: "#2f6b3a" }}>His</span> : buyButton(item)),
        )}
      </ul>
      <SectionLabel as="h2">His closet</SectionLabel>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tile("everyday", "🧥", "His usual jacket", "Goes with everything.", wearButton("everyday"))}
        {fits.map((item) => tile(item.key, item.icon, item.name, item.blurb, item.owned ? wearButton(FIT_OF_ITEM[item.key] ?? "everyday") : buyButton(item)))}
      </ul>
      <Note text={note} />
    </section>
  );
}

/** Undo for the fresh start, and the way back to it. */
export function StartSwitch({ mode }: { mode: EarningView["mode"] }) {
  const { pending, note, run } = useMiniAction();
  const before = mode === "before";
  return (
    <div className="space-y-1.5">
      <p>
        {before
          ? "What he had before the fresh start is showing, along with everything earned since."
          : "His place was emptied on December 25 so you can earn it. What he had is packed away, not deleted, and what you earn now stays either way."}
      </p>
      <button
        type="button"
        className="btn-ghost text-[0.8125rem]"
        disabled={pending}
        onClick={() => run(() => setMiniStartAction(before ? "fresh" : "before"))}
        data-testid="mini-start-switch"
      >
        {before ? "Start fresh again" : "Undo the fresh start"}
      </button>
      <Note text={note} />
    </div>
  );
}
