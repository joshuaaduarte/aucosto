"use client";

// "Copy a day you planned" (src/lib/copy-day.ts): pick one of your last
// planned days, untick what doesn't fit, add the rest as tentative blocks.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, SegmentedButtons } from "@/components/ui";
import { copyDayPlanAction, undoDayDraftAction } from "./actions";

export type CopyDayOption = {
  day: string;
  /** "Thu, Dec 10". */
  label: string;
  blocks: Array<{ id: string; title: string; window: string; repeats: boolean }>;
};

export function CopyDay({ target, days }: { target: "today" | "tomorrow"; days: CopyDayOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dayKey, setDayKey] = useState(days[0]?.day ?? "");
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [undoable, setUndoable] = useState(false);

  const day = days.find((option) => option.day === dayKey) ?? days[0];
  // Everything copied: nothing left to offer, but the note keeps its Undo.
  if (!day && !note) return null;
  const isPicked = (block: CopyDayOption["blocks"][number]) => changed[block.id] ?? block.repeats;
  const picked = (day?.blocks ?? []).filter(isPicked);

  const run = async (work: () => Promise<{ note: string; undoable: boolean }>) => {
    setBusy(true);
    try {
      const result = await work();
      setNote(result.note);
      setUndoable(result.undoable);
      router.refresh();
    } catch {
      setNote("That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      if (!day) return { note: "Nothing added.", undoable: false };
      const result = await copyDayPlanAction({
        target,
        sourceDay: day.day,
        ids: picked.map((block) => block.id),
      });
      if (!result.ok) return { note: result.error, undoable: false };
      const added =
        result.added > 0
          ? result.added === 1 ? "Added 1 block as a draft." : `Added ${result.added} blocks as drafts.`
          : "Nothing added.";
      return {
        note: result.leftOut ? `${added} ${result.leftOut}` : added,
        undoable: result.added > 0,
      };
    });

  const undo = () =>
    run(async () => {
      const result = await undoDayDraftAction(target);
      return result.ok
        ? { note: "Taken off the calendar.", undoable: false }
        : { note: result.error, undoable: true };
    });

  return (
    <Card as="section" padding="none" className="px-4 py-3.5" data-testid="copy-day">
      <button
        type="button"
        className="flex min-h-[2.5rem] w-full items-center justify-between gap-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
          Copy a day you planned
        </span>
        <span aria-hidden className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && day ? (
        <div className="mt-2 space-y-3">
          {days.length > 1 ? (
            <SegmentedButtons
              aria-label="Day to copy"
              value={day.day}
              onChange={setDayKey}
              options={days.map((option) => ({ value: option.day, label: option.label }))}
            />
          ) : (
            <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {day.label}
            </p>
          )}
          <ul>
            {day.blocks.map((block, index) => (
              <li
                key={block.id}
                style={index > 0 ? { borderTop: "1px solid var(--border-faint)" } : undefined}
              >
                <label className="flex min-h-[2.5rem] cursor-pointer items-center gap-3 py-1">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0"
                    style={{ accentColor: "var(--text)" }}
                    checked={isPicked(block)}
                    onChange={(event) => {
                      const { checked } = event.target;
                      setChanged((current) => ({ ...current, [block.id]: checked }));
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate text-[0.875rem]" style={{ color: "var(--text)" }}>
                    {block.title}
                  </span>
                  <span className="shrink-0 text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }}>
                    {block.window}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-ink h-9 px-3.5 text-[0.8125rem]"
            disabled={busy || picked.length === 0}
            onClick={add}
          >
            {busy ? "Saving…" : picked.length === 0 ? "Tick a block to add it" : `Add ${picked.length} to ${target}`}
          </button>
        </div>
      ) : null}
      {note ? (
        <p className="mt-2 text-[0.75rem]" role="status" style={{ color: "var(--text-muted)" }}>
          {note}{" "}
          {undoable ? (
            <button type="button" className="font-semibold underline" disabled={busy} onClick={undo}>
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </Card>
  );
}
