"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PersonAvatar, SectionLabel } from "@/components/ui";
import { KEEP_IN_TOUCH_CHOICES, cadenceLabel } from "@/lib/rolodex-reminders";
import { saveCircleAction } from "../people-actions";

export type CircleRow = {
  id: string;
  name: string;
  kind: string;
  hint: string;
  inCircle: boolean;
  suggested: boolean;
  cadenceDays: number | null;
};

type Pick = { inCircle: boolean; cadenceDays: number | null };

export function CirclePicker({ rows, target, hasCircle }: { rows: CircleRow[]; target: number; hasCircle: boolean }) {
  const router = useRouter();
  const [picks, setPicks] = useState<Map<string, Pick>>(
    () => new Map(rows.map((row) => [row.id, { inCircle: row.inCircle, cadenceDays: row.cadenceDays }])),
  );
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const picked = rows.filter((row) => picks.get(row.id)?.inCircle);
  // Stable lists: what you ticked stays where it was until you save.
  const top = useMemo(() => rows.filter((row) => row.inCircle || row.suggested), [rows]);
  // People found by search stay listed once ticked, even after the search is cleared.
  const q = query.trim().toLowerCase();
  const extra = rows.filter((row) => !row.inCircle && !row.suggested);
  const others = [
    ...extra.filter((row) => picks.get(row.id)?.inCircle),
    ...(q ? extra.filter((row) => !picks.get(row.id)?.inCircle && row.name.toLowerCase().includes(q)).slice(0, 20) : []),
  ];
  const changed = rows.some((row) => {
    const pick = picks.get(row.id)!;
    return pick.inCircle !== row.inCircle || (pick.inCircle && pick.cadenceDays !== row.cadenceDays);
  });

  const update = (id: string, next: Partial<Pick>) =>
    setPicks((current) => {
      const copy = new Map(current);
      copy.set(id, { ...copy.get(id)!, ...next });
      return copy;
    });

  const save = () => {
    setError(null);
    const payload = rows
      .map((row) => ({ row, pick: picks.get(row.id)! }))
      .filter(({ row, pick }) => pick.inCircle !== row.inCircle || (pick.inCircle && pick.cadenceDays !== row.cadenceDays))
      .map(({ row, pick }) => ({ personId: row.id, inCircle: pick.inCircle, cadenceDays: pick.inCircle ? pick.cadenceDays : null }));
    run(async () => {
      const result = await saveCircleAction(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push("/app/rolodex");
    });
  };

  const renderRow = (row: CircleRow) => {
    const pick = picks.get(row.id)!;
    return (
      <li
        key={row.id}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5"
        style={{
          background: pick.inCircle ? "var(--accent-tint)" : "var(--bg-tint)",
          border: "1px solid var(--border-faint)",
        }}
      >
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 [@media(pointer:coarse)]:min-h-[2.75rem]">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-[var(--accent)]"
            checked={pick.inCircle}
            onChange={(event) => update(row.id, { inCircle: event.target.checked })}
            aria-label={`${row.name} in your people`}
          />
          <PersonAvatar name={row.name} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
              {row.kind === "pet" ? `🐾 ${row.name}` : row.name}
            </span>
            {row.hint ? (
              <span className="block truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                {row.hint}
              </span>
            ) : null}
          </span>
        </label>
        {pick.inCircle ? (
          <select
            className="field h-8 w-auto py-0 text-[0.8125rem]"
            aria-label={`How often to keep in touch with ${row.name}`}
            value={pick.cadenceDays ?? ""}
            onChange={(event) => update(row.id, { cadenceDays: event.target.value ? Number(event.target.value) : null })}
          >
            <option value="">No reminder</option>
            {KEEP_IN_TOUCH_CHOICES.map((choice) => (
              <option key={choice.days} value={choice.days}>
                {choice.label}
              </option>
            ))}
            {pick.cadenceDays && !KEEP_IN_TOUCH_CHOICES.some((c) => c.days === pick.cadenceDays) ? (
              <option value={pick.cadenceDays}>{cadenceLabel(pick.cadenceDays)}</option>
            ) : null}
          </select>
        ) : null}
      </li>
    );
  };

  return (
    <div className="space-y-5 pb-24">
      <section className="space-y-2">
        <SectionLabel>{hasCircle ? "Your people and suggestions" : "Suggested from your history"}</SectionLabel>
        {top.length === 0 ? (
          <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            Nobody stands out yet. Search below to add people.
          </p>
        ) : (
          <ul className="space-y-1.5">{top.map(renderRow)}</ul>
        )}
      </section>

      <section className="space-y-2">
        <SectionLabel>Add someone else</SectionLabel>
        <input
          type="search"
          className="field w-full text-[0.875rem]"
          placeholder={`Search ${rows.length} contacts`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {others.length > 0 ? <ul className="space-y-1.5">{others.map(renderRow)}</ul> : null}
      </section>

      <div
        className="fixed inset-x-0 z-[42] px-4 pb-3 pt-2 lg:static lg:px-0"
        style={{ bottom: "calc(var(--mobile-tabbar-height) + var(--timer-bar-height, 0px) + var(--safe-area-bottom, 0px))" }}
      >
        <div
          className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl px-4 py-3"
          style={{ background: "var(--bg-elevated, var(--bg))", border: "1px solid var(--border-faint)", boxShadow: "0 4px 16px rgba(0,0,0,0.08)" }}
        >
          <span className="flex-1 text-[0.8125rem]" style={{ color: picked.length > target + 5 ? "var(--attention)" : "var(--text-muted)" }}>
            {picked.length} picked
            {picked.length > target + 5 ? ` · that's a lot to keep up with` : ` · about ${target} is plenty`}
          </span>
          {error ? (
            <span role="alert" className="text-[0.75rem]" style={{ color: "var(--attention)" }}>
              {error}
            </span>
          ) : null}
          <button type="button" className="btn-ink" disabled={pending || !changed} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
