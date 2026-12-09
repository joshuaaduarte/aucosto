// Settings layout pieces: a group heading over a card of rows, and one row
// that is collapsed to its name plus a one-line status and opens in place.
//
// Plain <details>, so it renders on the server and needs no client JS; the
// `open` attribute is left to the browser (and to SettingsHashOpener, which
// opens the row a #anchor points at). No hooks, so client components (the
// iPhone panel) can use these too.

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
      <h2
        className="px-1 text-[0.6875rem] font-semibold uppercase tracking-wider"
        style={{ color: "var(--text-faint)" }}
      >
        {title}
      </h2>
      {intro ? (
        <p className="px-1 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {intro}
        </p>
      ) : null}
      <div
        className="divide-y overflow-hidden rounded-md border"
        style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      >
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  id,
  title,
  status,
  hidden = false,
  children,
}: {
  id?: string;
  title: string;
  /** Kept mounted but not shown (a row whose content decides if it applies). */
  hidden?: boolean;
  /** One line: what is true now. Kept short; it truncates on a phone. */
  status?: string | null;
  children: React.ReactNode;
}) {
  return (
    <details
      id={id}
      hidden={hidden}
      className="settings-row group scroll-mt-4"
      style={{ borderColor: "var(--border-faint)" }}
    >
      <summary className="flex min-h-[3rem] cursor-pointer list-none items-center gap-3 px-4 py-2.5 transition-colors hover:bg-bg-hover [&::-webkit-details-marker]:hidden">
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
          className="shrink-0 transition-transform group-open:rotate-90"
          style={{ color: "var(--text-faint)" }}
        >
          <path d="m4 3 2.5 2.5L4 8" />
        </svg>
      </summary>
      <div className="min-w-0 px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}
