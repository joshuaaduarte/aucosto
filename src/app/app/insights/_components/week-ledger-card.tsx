// "Where the week went": one column per day, split into tracked time, the
// Mac, places, phone apps and unknown, then what the known time went to.
// Rules: src/lib/week-ledger.ts. Streamed by its pages (it reads up to two
// weeks of day strips), so it never holds the rest back.

import Link from "@/components/app-link";
import { ledgerDuration } from "@/lib/day-ledger";
import { categoryColor, categoryLabel } from "@/lib/time-categories";
import { weekLedgerChange, weekLedgerHeadline, type WeekLedgerItem } from "@/lib/week-ledger";
import { loadWeekLedgers } from "@/lib/week-ledger-data";
import { EmptyNote, SectionCard, StackedColumns } from "./charts";

const ITEMS_SHOWN = 8;
const KIND_COLOR = {
  tracked: "var(--text)",
  mac: categoryColor("computer"),
  place: categoryColor("errands"),
  phone: categoryColor("phone"),
  unknown: "var(--bg-tint-strong)",
} as const;
const KIND_LABEL = { tracked: "Tracked", mac: "On the Mac", place: "Out", phone: "Phone apps", unknown: "Unknown" } as const;
const KINDS = ["tracked", "mac", "place", "phone", "unknown"] as const;

function itemColor(item: WeekLedgerItem): string {
  return item.kind === "tracked" ? categoryColor(item.category ?? item.label) : KIND_COLOR[item.kind];
}

export function WeekLedgerFallback({ eyebrow }: { eyebrow: string }) {
  return (
    <SectionCard eyebrow={eyebrow} title="Where the week went">
      <div className="h-64 rounded-md" style={{ background: "var(--bg-tint)" }} aria-hidden />
    </SectionCard>
  );
}

export async function WeekLedgerCard({
  userId,
  days,
  before,
  eyebrow,
}: {
  userId: string;
  days: Date[];
  /** The days to compare against. */
  before: Date[];
  eyebrow: string;
}) {
  const [week, previous] = await loadWeekLedgers(userId, [days, before]);
  if (!week || !previous || week.days.length === 0) {
    return (
      <SectionCard eyebrow={eyebrow} title="Where the week went">
        <EmptyNote>Nothing recorded on these days yet.</EmptyNote>
      </SectionCard>
    );
  }
  const change = weekLedgerChange(week, previous);
  const shown = week.items.slice(0, ITEMS_SHOWN);
  const longest = Math.max(...shown.map((item) => item.minutes), 1);
  const beforeByKey = new Map(previous.items.map((item) => [item.key, item.minutes]));

  return (
    <SectionCard
      eyebrow={eyebrow}
      title="Where the week went"
      aside={
        <Link href="/app/time" className="text-[0.8125rem] underline underline-offset-2" style={{ color: "var(--text-muted)" }}>
          Fill in today
        </Link>
      }
    >
      <div data-testid="week-ledger">
        <p className="text-[1rem] font-semibold tabular" style={{ color: "var(--text)" }}>
          {weekLedgerHeadline(week)}
        </p>
        {change ? (
          <p className="mt-0.5 text-[0.8125rem] tabular" style={{ color: "var(--text-muted)" }}>
            {change}
          </p>
        ) : null}

        <div className="mt-4">
          <StackedColumns
            columns={week.days.map((day) => ({
              key: day.key,
              label: new Date(`${day.key}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
              total: day.awakeMinutes,
              segments: KINDS.map((kind) => ({ key: kind, value: day.minutes[kind], color: KIND_COLOR[kind] })),
            }))}
            formatTotal={(minutes) => `${ledgerDuration(minutes)} awake`}
          />
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {KINDS.filter((kind) => week.minutes[kind] > 0).map((kind) => (
            <li key={kind} className="flex items-center gap-1.5 text-[0.75rem] tabular" style={{ color: "var(--text-muted)" }}>
              <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: KIND_COLOR[kind], opacity: 0.85 }} />
              {KIND_LABEL[kind]} {ledgerDuration(week.minutes[kind])}
            </li>
          ))}
        </ul>

        <ul className="mt-5 space-y-2.5">
          {shown.map((item) => {
            const was = beforeByKey.get(item.key);
            return (
              <li key={item.key} data-testid="week-ledger-item">
                <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
                  <span className="min-w-0 truncate" style={{ color: "var(--text)" }}>
                    {item.kind === "tracked" && item.category ? categoryLabel(item.category) : item.label}
                  </span>
                  <span className="shrink-0 tabular" style={{ color: "var(--text)" }}>
                    {ledgerDuration(item.minutes)}
                    {previous.days.length >= 3 ? (
                      <span className="ml-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                        {was ? `was ${ledgerDuration(was)}` : "new"}
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }} aria-hidden>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(2, (item.minutes / longest) * 100)}%`, background: itemColor(item) }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Waking hours only. Each minute counts once, so phone use during tracked time counts as the tracked thing.
        </p>
      </div>
    </SectionCard>
  );
}
