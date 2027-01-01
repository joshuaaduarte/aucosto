// The top of Today: the date, and where you are, on one line.
//
// No greeting: it took a quarter of the first phone screen to say nothing the
// clock doesn't. The day itself starts right under this line.

export function HubHeader({
  todayLong,
  placeLine = null,
}: {
  todayLong: string;
  /** "Gym since 6:12 PM", from location signals, when known. */
  placeLine?: string | null;
}) {
  return (
    <header className="fade-in flex items-baseline justify-between gap-3">
      <h1
        className="shrink-0 text-[0.875rem] font-semibold tracking-tight sm:text-[1.5rem]"
        style={{ color: "var(--text)" }}
      >
        {todayLong}
      </h1>
      {placeLine ? (
        <p className="min-w-0 truncate text-[0.75rem] sm:text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
          📍 {placeLine}
        </p>
      ) : null}
    </header>
  );
}
