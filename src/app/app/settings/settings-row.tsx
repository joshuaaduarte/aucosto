// Settings layout pieces: a group heading over a card of rows, and one row
// that is collapsed to its name plus a one-line status and opens in place.
//
// Plain <details>, so it renders on the server and needs no client JS; the
// `open` attribute is left to the browser (and to SettingsHashOpener, which
// opens the row a #anchor points at). No hooks, so client components (the
// iPhone panel) can use these too.

import Link from "@/components/app-link";
import { Card, SectionLabel } from "@/components/ui";

export function SettingsGroup({
  id,
  title,
  intro,
  children,
}: {
  id?: string;
  title: string;
  intro?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4 space-y-2" aria-label={title}>
      <SectionLabel as="h2" className="px-1">
        {title}
      </SectionLabel>
      {intro ? (
        <p className="px-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {intro}
        </p>
      ) : null}
      <Card padding="none" className="divide-y overflow-hidden" style={{ borderColor: "var(--border-soft)" }}>
        {children}
      </Card>
    </section>
  );
}

export function SettingsRow({
  id,
  title,
  status,
  children,
}: {
  id?: string;
  title: string;
  /** One line: what is true now. Kept short; it truncates on a phone. */
  status?: string | null;
  children: React.ReactNode;
}) {
  return (
    <details
      id={id}
      className="settings-row group scroll-mt-4"
      style={{ borderColor: "var(--border-faint)" }}
    >
      <summary className="flex min-h-[3rem] cursor-pointer list-none items-center gap-3 px-4 py-2.5 transition-colors hover:bg-bg-hover [&::-webkit-details-marker]:hidden">
        <RowName title={title} status={status} />
        <Chevron className="transition-transform group-open:rotate-90" />
      </summary>
      <div className="min-w-0 px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

/** A row whose controls live on another page: one tap goes there. */
export function SettingsLinkRow({
  id,
  href,
  title,
  status,
}: {
  id?: string;
  href: string;
  title: string;
  status?: string | null;
}) {
  return (
    <Link
      id={id}
      href={href}
      className="flex min-h-[3rem] scroll-mt-4 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-bg-hover"
      style={{ borderColor: "var(--border-faint)" }}
    >
      <RowName title={title} status={status} />
      <Chevron />
    </Link>
  );
}

function RowName({ title, status }: { title: string; status?: string | null }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
        {title}
      </span>
      {status ? (
        <span className="block truncate text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          {status}
        </span>
      ) : null}
    </span>
  );
}

function Chevron({ className = "" }: { className?: string }) {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 11 11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 ${className}`}
      style={{ color: "var(--text-faint)" }}
    >
      <path d="m4 3 2.5 2.5L4 8" />
    </svg>
  );
}
