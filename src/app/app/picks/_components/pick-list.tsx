"use client";

import Link from "@/components/app-link";
import { useState } from "react";
import { Card, EmptyState, FoldChevron, SegmentedButtons } from "@/components/ui";
import { PICK_TOPICS, pickDetail, type PickRow } from "@/lib/better-picks";
import { categoryColor } from "@/lib/time-categories";
import { useSave } from "../../_components/use-save";
import { setPickStateAction } from "../actions";

const topicLabel = (key: PickRow["topic"]) => PICK_TOPICS.find((topic) => topic.key === key)!.label;

function Row({ pick }: { pick: PickRow }) {
  const { busy, save } = useSave();
  const open = pick.state === "open";
  return (
    <li className="flex items-center gap-3 py-2.5" style={{ borderColor: "var(--border-faint)" }} data-testid="pick-row">
      <Link href={`/app/picks/${encodeURIComponent(pick.id)}`} className="group min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-medium leading-snug group-hover:underline [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
          {pick.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {pickDetail(pick)}
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full" style={{ background: categoryColor(pick.topic) }} aria-hidden />
            {topicLabel(pick.topic)}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="btn-ghost shrink-0"
        disabled={busy}
        aria-label={open ? `Hide ${pick.title}` : `Put ${pick.title} on the list again`}
        onClick={() =>
          open
            ? void save(() => setPickStateAction(pick.id, "hidden"), "Hidden", () => setPickStateAction(pick.id, "open"))
            : void save(() => setPickStateAction(pick.id, "open"), "On the list again", () => setPickStateAction(pick.id, pick.state))
        }
      >
        {open ? "Hide" : "Again"}
      </button>
    </li>
  );
}

export function PickList({ picks }: { picks: PickRow[] }) {
  const [show, setShow] = useState<"all" | "watch" | "read">("all");
  const shown = picks.filter((pick) => pick.state === "open" && (show === "all" || pick.kind === show));
  const finished = picks.filter((pick) => pick.state === "finished");
  const hidden = picks.filter((pick) => pick.state === "hidden");
  return (
    <div className="space-y-4">
      <SegmentedButtons
        aria-label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: "all", label: "All" },
          { value: "watch", label: "Watch" },
          { value: "read", label: "Read" },
        ]}
      />
      {shown.length > 0 ? (
        <Card as="section">
          <ul className="divide-y">
            {shown.map((pick) => (
              <Row key={pick.id} pick={pick} />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title="Nothing left here" body="Paste a link above, or ask Claude for a fresh set." />
      )}
      {[
        { label: "Finished", rows: finished },
        { label: "Hidden", rows: hidden },
      ].map(({ label, rows }) =>
        rows.length > 0 ? (
          <details key={label} className="group" data-testid={`picks-${label.toLowerCase()}`}>
            <summary
              className="flex cursor-pointer list-none items-center gap-1.5 text-[0.8125rem] font-medium [@media(pointer:coarse)]:min-h-10 [&::-webkit-details-marker]:hidden"
              style={{ color: "var(--text-muted)" }}
            >
              <FoldChevron />
              {label} ({rows.length})
            </summary>
            <Card className="mt-2">
              <ul className="divide-y">
                {rows.map((pick) => (
                  <Row key={pick.id} pick={pick} />
                ))}
              </ul>
            </Card>
          </details>
        ) : null,
      )}
    </div>
  );
}
