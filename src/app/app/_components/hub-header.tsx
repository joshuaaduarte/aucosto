// The top of Today: the date and a greeting, nothing more.
//
// It used to carry a sentence restating the running timer and the week's
// hours, plus the streak and game lines stacked under it, which pushed the
// day itself below the first phone screen. The numbers now live in the
// glance row right under this header.

export function HubHeader({
  todayLong,
  greeting,
  firstName,
  placeLine = null,
}: {
  todayLong: string;
  greeting: string;
  firstName: string | undefined;
  /** "At Gym since 6:12pm" — from location signals, when known. */
  placeLine?: string | null;
}) {
  return (
    <header className="fade-in">
      <p
        className="text-[0.72rem] font-medium uppercase tracking-wider"
        style={{ color: "var(--text-faint)" }}
      >
        {todayLong}
        {placeLine ? <span className="normal-case tracking-normal"> · 📍 {placeLine}</span> : null}
      </p>
      <h1
        className="mt-1 text-[1.75rem] font-bold tracking-tight sm:text-[2.125rem]"
        style={{ color: "var(--text)", letterSpacing: "-0.03em" }}
      >
        {greeting}
        {firstName ? `, ${firstName}` : ""}.
      </h1>
    </header>
  );
}
