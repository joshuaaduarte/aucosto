"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { EmptyState, PersonAvatar, SectionLabel } from "@/components/ui";
import { applyCleanupAction, setPersonHiddenAction, undoMergeAction } from "../people-actions";

export type CleanupCard = { id: string; name: string; details: string };
type MergeRow = { key: string; keep: CleanupCard; from: CleanupCard; reason: string; sure: boolean };
type HideRow = { key: string; id: string; name: string; reason: string };

const rowStyle = (on: boolean) => ({
  background: on ? "var(--accent-tint)" : "var(--bg-tint)",
  border: "1px solid var(--border-faint)",
});

/** How many suggestions show at a time: about one sitting's worth on a phone. */
const BATCH = 10;

export function CleanupReview({
  merges: allMerges,
  hides: allHides,
  people,
  done,
}: {
  merges: MergeRow[];
  hides: HideRow[];
  people: Array<{ id: string; name: string }>;
  done: {
    merges: Array<{ mergeId: string; keepName: string; fromName: string }>;
    hidden: Array<{ id: string; name: string }>;
  };
}) {
  const router = useRouter();
  // The next ones move up once these are answered.
  const merges = allMerges.slice(0, BATCH);
  const hides = allHides.slice(0, BATCH - merges.length);
  const waiting = allMerges.length + allHides.length - merges.length - hides.length;
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set([...merges.filter((m) => m.sure).map((m) => m.key), ...hides.map((h) => h.key)]),
  );
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const toMerge = merges.filter((m) => ticked.has(m.key));
  const toHide = hides.filter((h) => ticked.has(h.key));
  const total = merges.length + hides.length;
  const q = query.trim().toLowerCase();
  const suggestedIds = new Set(allHides.map((h) => h.id));
  const found = q ? people.filter((p) => !suggestedIds.has(p.id) && p.name.toLowerCase().includes(q)).slice(0, 12) : [];

  const toggle = (key: string) =>
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const act = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setNotice(null);
    run(async () => {
      const result = await work();
      if (!result.ok) setNotice(result.error);
      router.refresh();
    });
  };

  const apply = () =>
    act(async () => {
      const result = await applyCleanupAction({
        merges: toMerge.map((m) => ({ keepId: m.keep.id, fromId: m.from.id })),
        hides: toHide.map((h) => h.id),
        skipped: [...merges, ...hides].filter((row) => !ticked.has(row.key)).map((row) => row.key),
      });
      if (result.ok && result.problems.length > 0) return { ok: false, error: result.problems.join(" ") };
      return result;
    });

  const label =
    [toMerge.length ? `Merge ${toMerge.length}` : "", toHide.length ? `${toMerge.length ? "hide" : "Hide"} ${toHide.length}` : ""]
      .filter(Boolean)
      .join(" and ") || (waiting > 0 ? "Keep these as they are" : "Keep them all");

  return (
    <div className={total > 0 ? "space-y-6 pb-24" : "space-y-6"}>
      {total === 0 ? <EmptyState title="Nothing to clean up." /> : null}

      {merges.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel>Same person?</SectionLabel>
          <ul className="space-y-1.5">
            {merges.map((m) => (
              <TickRow
                key={m.key}
                on={ticked.has(m.key)}
                onToggle={() => toggle(m.key)}
                label={`Merge ${m.from.name} into ${m.keep.name}`}
                name={m.keep.name}
              >
                <Line strong>{m.keep.name}</Line>
                <Line>Keeps: {m.keep.details}</Line>
                <Line>
                  Folds in: {m.from.name} ({m.from.details})
                </Line>
                <Line faint>{m.reason}</Line>
              </TickRow>
            ))}
          </ul>
        </section>
      ) : null}

      {hides.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel>Hide from the Rolodex</SectionLabel>
          <ul className="space-y-1.5">
            {hides.map((h) => (
              <TickRow key={h.key} on={ticked.has(h.key)} onToggle={() => toggle(h.key)} label={`Hide ${h.name}`} name={h.name}>
                <Line strong>{h.name}</Line>
                <Line faint>{h.reason}</Line>
              </TickRow>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <SectionLabel>Hide someone else</SectionLabel>
        <input
          type="search"
          className="field w-full text-[0.875rem]"
          placeholder={`Search ${people.length} contacts`}
          aria-label="Search contacts to hide"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {found.length > 0 ? (
          <ul className="space-y-1.5">
            {found.map((p) => (
              <ActionRow key={p.id} text={p.name} action="Hide" disabled={pending} onClick={() => act(() => setPersonHiddenAction(p.id, true))} />
            ))}
          </ul>
        ) : null}
      </section>

      {done.merges.length + done.hidden.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel>Already cleaned up</SectionLabel>
          <ul className="space-y-1.5">
            {done.merges.map((m) => (
              <ActionRow
                key={m.mergeId}
                text={m.fromName === m.keepName ? `Merged two ${m.keepName} cards` : `Merged ${m.fromName} into ${m.keepName}`}
                action="Undo"
                disabled={pending}
                onClick={() => act(() => undoMergeAction(m.mergeId))}
              />
            ))}
            {done.hidden.map((p) => (
              <ActionRow key={p.id} text={`Hid ${p.name}`} action="Undo" disabled={pending} onClick={() => act(() => setPersonHiddenAction(p.id, false))} />
            ))}
          </ul>
        </section>
      ) : null}

      {notice ? (
        <p role="alert" className="text-[0.8125rem]" style={{ color: "var(--attention)" }}>
          {notice}
        </p>
      ) : null}

      {total > 0 ? (
        <div
          className="fixed inset-x-0 z-[42] px-4 pb-3 pt-2 lg:static lg:px-0"
          style={{ bottom: "calc(var(--mobile-tabbar-height) + var(--timer-bar-height, 0px) + var(--safe-area-bottom, 0px))" }}
        >
          <div
            className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl px-4 py-3"
            style={{ background: "var(--bg-elevated, var(--bg))", border: "1px solid var(--border-faint)", boxShadow: "0 4px 16px rgba(0,0,0,0.08)" }}
          >
            <span className="flex-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              Anything you leave unticked stays as it is and won&apos;t be suggested again.
              {waiting > 0 ? ` ${waiting} more after these.` : ""}
            </span>
            <button type="button" className="btn-ink shrink-0" disabled={pending} onClick={apply}>
              {pending ? "Working…" : label}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TickRow({ on, onToggle, label, name, children }: { on: boolean; onToggle: () => void; label: string; name: string; children: ReactNode }) {
  return (
    <li className="rounded-lg px-3 py-2.5" style={rowStyle(on)}>
      <label className="flex cursor-pointer items-center gap-3 [@media(pointer:coarse)]:min-h-[2.75rem]">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--accent)]" checked={on} onChange={onToggle} aria-label={label} />
        <PersonAvatar name={name} size="sm" />
        <span className="min-w-0 flex-1">{children}</span>
      </label>
    </li>
  );
}

function Line({ strong, faint, children }: { strong?: boolean; faint?: boolean; children: ReactNode }) {
  return (
    <span
      className={`block break-words ${strong ? "text-[0.875rem] font-medium" : "text-[0.75rem]"}`}
      style={{ color: strong ? "var(--text)" : faint ? "var(--text-faint)" : "var(--text-muted)" }}
    >
      {children}
    </span>
  );
}

function ActionRow({ text, action, disabled, onClick }: { text: string; action: string; disabled: boolean; onClick: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-lg px-3 py-2" style={rowStyle(false)}>
      <span className="min-w-0 flex-1 break-words text-[0.875rem]" style={{ color: "var(--text)" }}>
        {text}
      </span>
      <button type="button" className="btn-ghost h-8 shrink-0 px-3 text-[0.75rem]" disabled={disabled} onClick={onClick} aria-label={`${action}: ${text}`}>
        {action}
      </button>
    </li>
  );
}
