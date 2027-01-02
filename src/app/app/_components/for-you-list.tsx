import Link from "@/components/app-link";
import type { ReactNode } from "react";

// "For you" on Today: the small asks of the day, one line each, in one card.
//
// The hub used to give every ask its own bordered card (sleep log, yesterday's
// reflection, weekly review, birthdays, "Did these happen?", tidy notes, what
// Claude added), each with its own stripe or tint, so nothing read as more
// important than anything else and the day itself got pushed down. Here each
// ask is one row with a short summary. A row with a link goes straight there;
// a row with a body opens in place and shows the same card it always did,
// with the same controls, flattened so it doesn't sit as a box in a box.
//
// Plain <details>: no client JS, server-rendered bodies, and React leaves the
// open state alone across router refreshes because it never sets `open`.

export type ForYouItem = {
  key: string;
  /** One emoji or symbol, shown in a small round chip. */
  icon: string;
  title: string;
  /** Short muted text after the title: a count, a name, a time. */
  detail?: string | null;
  /** Goes straight here when tapped (no body). */
  href?: string;
  /** Opens in place when tapped. */
  body?: ReactNode;
  /** Needs an answer, not just a look: the count chip is filled. */
  needsAnswer?: boolean;
};

function Chevron() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="for-you-chevron shrink-0 transition-transform"
      style={{ color: "var(--text-faint)" }}
    >
      <path d="m4.5 3 3 3-3 3" />
    </svg>
  );
}

function RowFace({ item }: { item: ForYouItem }) {
  return (
    <>
      <span
        aria-hidden
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[0.9rem]"
        style={{ background: "var(--bg-tint)" }}
      >
        {item.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
          {item.title}
        </span>
        {item.detail ? (
          <span className="block truncate text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {item.detail}
          </span>
        ) : null}
      </span>
      {item.needsAnswer ? (
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: "var(--accent)" }}
        />
      ) : null}
      <Chevron />
    </>
  );
}

const rowClass =
  "flex min-h-[3.25rem] w-full cursor-pointer list-none items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-bg-hover";

function Row({ item }: { item: ForYouItem }) {
  return (
    <li data-testid={`for-you-${item.key}`} style={{ borderColor: "var(--border-faint)" }}>
      {item.body ? (
        <details className="for-you-row group">
          <summary className={rowClass}>
            <RowFace item={item} />
          </summary>
          <div className="for-you-body px-4 pb-3">{item.body}</div>
        </details>
      ) : (
        <Link href={item.href ?? "#"} className={rowClass}>
          <RowFace item={item} />
        </Link>
      )}
    </li>
  );
}

export function ForYouList({
  items,
  rest = [],
  footer = null,
}: {
  /** The rows worth seeing now (arrangeForYou in _lib/today-moment.ts). */
  items: ForYouItem[];
  /** The others, behind one "N more" line. */
  rest?: ForYouItem[];
  /** A quiet line under the rows (the insight of the day). */
  footer?: ReactNode;
}) {
  if (items.length === 0 && !footer) return null;
  return (
    <section
      aria-label="For you"
      data-testid="for-you"
      className="fade-in-delay-1 overflow-hidden rounded-xl border"
      style={{ borderColor: "var(--border)", background: "var(--bg-page)" }}
    >
      {items.length > 0 ? (
        <>
          <p
            className="flex items-center gap-2 px-4 pb-1 pt-3 text-[0.6875rem] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            For you
            <span
              className="rounded-full px-1.5 text-[0.6875rem] tabular normal-case tracking-normal"
              style={{ background: "var(--bg-tint-strong)", color: "var(--text-muted)" }}
            >
              {items.length + rest.length}
            </span>
          </p>
          <ul className="divide-y" style={{ borderColor: "var(--border-faint)" }}>
            {items.map((item) => (
              <Row key={item.key} item={item} />
            ))}
          </ul>
          {rest.length > 0 ? (
            <details className="for-you-row border-t" style={{ borderColor: "var(--border-faint)" }} data-testid="for-you-more">
              <summary
                className="flex min-h-[2.75rem] cursor-pointer list-none items-center justify-between gap-3 px-4 text-[0.8125rem] transition-colors hover:bg-bg-hover"
                style={{ color: "var(--text-muted)" }}
              >
                {rest.length} more, for later
                <Chevron />
              </summary>
              <ul className="divide-y border-t" style={{ borderColor: "var(--border-faint)" }}>
                {rest.map((item) => (
                  <Row key={item.key} item={item} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
      {footer ? (
        <div
          className={items.length > 0 ? "border-t" : undefined}
          style={{ borderColor: "var(--border-faint)" }}
        >
          {footer}
        </div>
      ) : null}
    </section>
  );
}
