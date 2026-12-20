"use client";

// "Build his room" on Mini Josh's page: the parts he has (from focus timers
// and from tasks and habits done), the stations parts build (a 3D printer,
// a woodshop) with what each has made and what's next, then room things and
// outfits. Rules: src/lib/mini-me-focus.ts; buying: ../actions.ts.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SectionLabel } from "@/components/ui";
import {
  FIT_OF_ITEM,
  PARTS_PER_HABIT,
  PARTS_PER_TASK,
  STATION_MAKES,
  type FocusView,
  type StationWork,
  type WornFit,
} from "@/lib/mini-me-focus";
import { buyMiniItemAction, wearMiniFitAction } from "../actions";

type ShopEntry = FocusView["shop"][number];

export function BuildRoom({
  focus,
  workshop,
  fit,
  part,
}: {
  focus: FocusView;
  workshop: StationWork[];
  fit: WornFit;
  /** Which tab: stations and room things, or the closet. */
  part: "build" | "closet";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  const buy = (key: ShopEntry["key"]) => {
    setNote(null);
    startTransition(async () => {
      const result = await buyMiniItemAction(key);
      setNote(result.ok ? (result.note ?? null) : (result.error ?? null));
      if (result.ok) router.refresh();
    });
  };

  const wear = (name: string) => {
    setNote(null);
    startTransition(async () => {
      const result = await wearMiniFitAction(name);
      setNote(result.ok ? (result.note ?? null) : (result.error ?? null));
      if (result.ok) router.refresh();
    });
  };

  const stations = focus.shop.filter((item) => item.kind === "station");
  const things = focus.shop.filter(
    (item) => item.kind === "room" || item.kind === "outfit",
  );
  const fits = focus.shop.filter((item) => item.kind === "fit");

  const buyButton = (item: ShopEntry) => (
    <button
      type="button"
      className="btn-ghost self-start text-[0.75rem]"
      disabled={pending || !item.affordable}
      onClick={() => buy(item.key)}
      data-testid={`buy-${item.key}`}
      title={
        item.affordable
          ? undefined
          : `Needs ${item.cost - focus.parts} more parts`
      }
    >
      {item.kind === "station" ? "Build" : "Buy"} · ⚙️ {item.cost}
    </button>
  );

  return (
    <section
      className="space-y-5"
      data-testid={part === "closet" ? "closet" : "build-room"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <SectionLabel as="h2">
          {part === "closet" ? "His closet" : "Build his room"}
        </SectionLabel>
        <span
          className="text-[1rem] font-semibold"
          style={{ color: "var(--text)" }}
          data-testid="focus-parts"
        >
          ⚙️ {focus.parts} {focus.parts === 1 ? "part" : "parts"}
        </span>
      </div>
      {part === "build" ? (
        <>
          <p
            className="text-[0.8125rem]"
            style={{ color: "var(--text-muted)" }}
          >
            Parts come from getting things done: {PARTS_PER_TASK} for each task
            you finish, {PARTS_PER_HABIT} for each habit, and 5 for every 25
            focused minutes.
            {focus.partsEarned > 0
              ? ` Last 30 days: ${focus.partsFromDone} from tasks and habits, ${focus.partsFromFocus} from focus.`
              : ""}
          </p>

          <ul className="space-y-2">
            {stations.map((item) => {
              const work = workshop.find((w) => w.station === item.key);
              const list =
                STATION_MAKES[item.key as "printer" | "woodshop"] ?? [];
              return (
                <li
                  key={item.key}
                  className="rounded-lg border px-3 py-3"
                  style={{
                    borderColor: "var(--border-soft)",
                    background: item.owned ? "transparent" : "var(--bg-hover)",
                  }}
                  data-testid={`station-${item.key}`}
                >
                  <div className="flex items-start gap-3">
                    <span className="text-[1.5rem] leading-none" aria-hidden>
                      {item.icon}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="text-[1rem] font-semibold"
                          style={{ color: "var(--text)" }}
                        >
                          {item.name}
                        </span>
                        {item.owned ? (
                          <span
                            className="text-[0.75rem] font-medium"
                            style={{ color: "#2f6b3a" }}
                          >
                            Built
                          </span>
                        ) : (
                          buyButton(item)
                        )}
                      </div>
                      <p
                        className="text-[0.75rem]"
                        style={{ color: "var(--text-faint)" }}
                      >
                        {item.blurb}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {list.map((thing) => {
                          const made =
                            work?.made.some((m) => m.key === thing.key) ??
                            false;
                          return (
                            <span
                              key={thing.key}
                              className="rounded-full border px-2 py-0.5 text-[0.6875rem]"
                              style={{
                                borderColor: "var(--border-soft)",
                                color: made
                                  ? "var(--text)"
                                  : "var(--text-faint)",
                                opacity: made ? 1 : 0.7,
                              }}
                              data-testid={`made-${thing.key}`}
                            >
                              {made ? thing.icon : "○"}{" "}
                              {thing.name.replace(/^an? /, "")}
                            </span>
                          );
                        })}
                      </div>
                      {work?.built ? (
                        <p
                          className="text-[0.75rem]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {work.making
                            ? `Making ${work.making.name}: ${work.making.left} more ${work.making.left === 1 ? "task or habit" : "tasks or habits"} done.`
                            : "Everything here is made. It's on his shelf."}
                        </p>
                      ) : (
                        <p
                          className="text-[0.75rem]"
                          style={{ color: "var(--text-faint)" }}
                        >
                          Once it&apos;s built, every task or habit you finish
                          counts toward the next thing he makes.
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="space-y-2">
            <h3
              className="text-[0.8125rem] font-semibold"
              style={{ color: "var(--text)" }}
            >
              Room things and accessories
            </h3>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {things.map((item) => (
                <li
                  key={item.key}
                  className="flex flex-col gap-1.5 rounded-lg border px-3 py-2.5"
                  style={{ borderColor: "var(--border-soft)" }}
                  data-testid={`shop-${item.key}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="text-[1.25rem]" aria-hidden>
                      {item.icon}
                    </span>
                    <span
                      className="text-[0.8125rem] font-medium"
                      style={{ color: "var(--text)" }}
                    >
                      {item.name}
                    </span>
                  </span>
                  <span
                    className="text-[0.6875rem] leading-snug"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {item.blurb}
                  </span>
                  {item.owned ? (
                    <span
                      className="text-[0.75rem] font-medium"
                      style={{ color: "#2f6b3a" }}
                    >
                      {item.kind === "outfit"
                        ? "He's wearing it"
                        : "In his room"}
                    </span>
                  ) : (
                    buyButton(item)
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            He changes on his own: PJs from 8:30 PM, workout clothes for a run
            or a stretch. The rest of the time he wears what you pick here.
          </p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <li
              className="flex flex-col gap-1.5 rounded-lg border px-3 py-2.5"
              style={{ borderColor: "var(--border-soft)" }}
              data-testid="fit-everyday"
            >
              <span className="flex items-center gap-2">
                <span className="text-[1.25rem]" aria-hidden>
                  🧥
                </span>
                <span
                  className="text-[0.8125rem] font-medium"
                  style={{ color: "var(--text)" }}
                >
                  Usual jacket
                </span>
              </span>
              <span
                className="text-[0.6875rem] leading-snug"
                style={{ color: "var(--text-faint)" }}
              >
                Tan corduroy over a grey hoodie.
              </span>
              {fit === "everyday" ? (
                <span
                  className="text-[0.75rem] font-medium"
                  style={{ color: "#2f6b3a" }}
                >
                  Wearing it
                </span>
              ) : (
                <button
                  type="button"
                  className="btn-ghost self-start text-[0.75rem]"
                  disabled={pending}
                  onClick={() => wear("everyday")}
                >
                  Wear
                </button>
              )}
            </li>
            {fits.map((item) => {
              const name = FIT_OF_ITEM[item.key] ?? "everyday";
              return (
                <li
                  key={item.key}
                  className="flex flex-col gap-1.5 rounded-lg border px-3 py-2.5"
                  style={{ borderColor: "var(--border-soft)" }}
                  data-testid={`shop-${item.key}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="text-[1.25rem]" aria-hidden>
                      {item.icon}
                    </span>
                    <span
                      className="text-[0.8125rem] font-medium"
                      style={{ color: "var(--text)" }}
                    >
                      {item.name}
                    </span>
                  </span>
                  <span
                    className="text-[0.6875rem] leading-snug"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {item.blurb}
                  </span>
                  {!item.owned ? (
                    buyButton(item)
                  ) : fit === name ? (
                    <span
                      className="text-[0.75rem] font-medium"
                      style={{ color: "#2f6b3a" }}
                    >
                      Wearing it
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost self-start text-[0.75rem]"
                      disabled={pending}
                      onClick={() => wear(name)}
                      data-testid={`wear-${name}`}
                    >
                      Wear
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {note ? (
        <p
          className="text-[0.8125rem]"
          style={{ color: "var(--text-muted)" }}
          role="status"
          data-testid="build-note"
        >
          {note}
        </p>
      ) : null}
    </section>
  );
}
