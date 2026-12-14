import Link from "next/link";
import {
  DoListMock,
  FitTasksMock,
  HomeListMock,
  MoneyMock,
  OneTapMock,
  PauseMock,
  PeopleMock,
  PhoneNoticesMock,
  PhoneToday,
  StreakMock,
  TellClaudeMock,
  ThreeLayersMock,
} from "./_landing/mockups";

// Public landing page (logged-out). Previews are drawn in code from made-up
// data — see _landing/mockups.tsx — so they never show a real account.

function ArrowRight(): React.ReactElement {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 13 13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.5 6.5h8M7 3l3.5 3.5L7 10" />
    </svg>
  );
}

function SectionHead({
  eyebrow,
  title,
  muted,
  body,
}: {
  eyebrow: string;
  title: string;
  muted?: string;
  body?: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="eyebrow mb-3">{eyebrow}</p>
      <h2
        className="text-[1.75rem] font-semibold leading-[1.15] tracking-tight sm:text-[2.25rem]"
        style={{ color: "var(--text)" }}
      >
        {title}
        {muted ? (
          <>
            {" "}
            <span style={{ color: "var(--text-muted)" }}>{muted}</span>
          </>
        ) : null}
      </h2>
      {body ? (
        <p
          className="mt-4 text-[0.9375rem] leading-relaxed sm:text-base"
          style={{ color: "var(--text-muted)" }}
        >
          {body}
        </p>
      ) : null}
    </div>
  );
}

function Caption({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-3 px-1">
      <p className="text-[0.9375rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
        {title}
      </p>
      <p className="mt-1 text-[0.875rem] leading-relaxed" style={{ color: "var(--text-muted)" }}>
        {body}
      </p>
    </div>
  );
}

function Section({
  children,
  id,
  tinted = false,
}: {
  children: React.ReactNode;
  id?: string;
  tinted?: boolean;
}) {
  return (
    <section
      id={id}
      style={{
        borderTop: "1px solid var(--border-faint)",
        background: tinted ? "var(--bg-tint)" : undefined,
      }}
    >
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 sm:py-24">{children}</div>
    </section>
  );
}

const everything: Array<[string, string]> = [
  ["Time", "Timers, learned durations, where the week went"],
  ["Calendar", "Your blocks plus Google, Outlook and phone calendars"],
  ["Do List", "Today, Upcoming and Someday, with dates and repeats"],
  ["Habits", "One tap, Apple Health, never miss twice"],
  ["Projects", "Three at a time, with seasons and a review"],
  ["Money", "Accounts, budgets, bills and statement checks"],
  ["Home", "Shared lists, chores and upkeep"],
  ["People", "Keep in touch, birthdays and gift lists"],
  ["Reflect", "A short evening check-in"],
  ["Weekly review", "Look back, then pick three"],
  ["Insights", "Patterns across all of it"],
  ["iPhone app", "Widgets, lock-screen timer, Health"],
];

export default function LandingPage() {
  return (
    <div
      className="flex min-h-screen flex-col overflow-x-hidden"
      style={{ backgroundColor: "var(--bg-app)", color: "var(--text)" }}
    >
      {/* Top bar */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5 sm:px-10 sm:py-6">
        <span className="text-[1rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
          aucosto
        </span>
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[0.8125rem] font-medium transition-colors hover:bg-bg-hover"
          style={{ color: "var(--text-muted)" }}
        >
          Sign in
          <ArrowRight />
        </Link>
      </header>

      {/* Hero */}
      <main className="mx-auto grid w-full max-w-6xl items-center gap-12 px-6 pb-16 pt-6 sm:px-10 sm:pb-24 sm:pt-10 lg:grid-cols-[1.1fr_1fr] lg:gap-8">
        <div className="fade-in">
          <p className="eyebrow">A day planner that fills itself in</p>
          <h1
            className="mt-4 text-[2.5rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[3.5rem] lg:text-[4.25rem]"
            style={{ color: "var(--text)" }}
          >
            Know where your day{" "}
            <span style={{ color: "var(--accent)" }}>actually</span> went.
          </h1>
          <p
            className="fade-in-delay-1 mt-6 max-w-xl text-[1.0625rem] leading-[1.6]"
            style={{ color: "var(--text-muted)" }}
          >
            Plan the day, then live it. Your phone notices drives, walks and
            places. Claude logs what you tell it. Aucosto keeps your plan
            next to what really happened, so you mostly just tap yes.
          </p>
          <div className="fade-in-delay-2 mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link href="/login" className="btn-ink">
              Sign in
              <span className="ml-2">
                <ArrowRight />
              </span>
            </Link>
            <a
              href="#capture"
              className="text-[0.875rem] font-medium hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              See how it works
            </a>
          </div>
          <p className="fade-in-delay-3 mt-6 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Invite only. Made for one person, or one household.
          </p>
        </div>

        <div className="fade-in-delay-2 relative">
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-3xl"
            style={{ background: "var(--accent-tint-strong)" }}
            aria-hidden
          />
          <div className="relative">
            <PhoneToday />
          </div>
        </div>
      </main>

      {/* Capture */}
      <Section id="capture">
        <SectionHead
          eyebrow="Low-effort capture"
          title="You barely log anything."
          muted="The day writes itself down, and you check it."
          body="Timers are the part everyone quits. So most of your day arrives on its own, and anything Aucosto guesses waits for a yes."
        />
        <div className="mt-12 grid gap-8 md:grid-cols-3 md:gap-5">
          <div>
            <TellClaudeMock />
            <Caption
              title="Tell Claude"
              body="Text what you're doing in plain words. Claude stops one timer, starts the next and fills the gap. Every change can be undone."
            />
          </div>
          <div>
            <PhoneNoticesMock />
            <Caption
              title="Your phone notices"
              body="The iPhone app picks up drives and walks, and arriving at or leaving a saved place starts or stops a timer."
            />
          </div>
          <div>
            <OneTapMock />
            <Caption
              title="Quiet days fill in"
              body="Forgot to log the morning? Today drafts it from your usual day and phone trips. One tap logs it."
            />
          </div>
        </div>
      </Section>

      {/* Three layers */}
      <Section tinted>
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.25fr] lg:gap-14">
          <SectionHead
            eyebrow="Planned, actual, live"
            title="One day, three layers."
            muted="The plan, what happened and what’s next."
            body="When something runs long, Aucosto shows what slides and what stays fixed. Nothing moves until you tap. It also learns how long things really take, so tomorrow's plan is a bit more honest."
          />
          <ThreeLayersMock />
        </div>
      </Section>

      {/* Self-tending */}
      <Section>
        <SectionHead
          eyebrow="Lists that tend themselves"
          title="Less upkeep."
          muted="Your lists clean up after themselves."
        />
        <div className="mt-12 grid gap-8 md:grid-cols-3 md:gap-5">
          <div>
            <DoListMock />
            <Caption
              title="Do List"
              body="Type “renew passport by Friday” and the date is set. Repeats come back on their own, and old tasks sink out of Today."
            />
          </div>
          <div>
            <FitTasksMock />
            <Caption
              title="Fit them in"
              body="Tasks with no time get slotted into today's open gaps, sized by how long they usually take."
            />
          </div>
          <div>
            <PeopleMock />
            <Caption
              title="People"
              body="Write “lunch with Sam” and Sam gets a contact note. Aucosto nudges you when it's been a while."
            />
          </div>
        </div>
      </Section>

      {/* Phone + streaks */}
      <Section tinted>
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-10">
          <div>
            <SectionHead
              eyebrow="Phone time"
              title="A pause before the scroll."
              body="Phone time shows up on Today. Before a time-sink app opens, you get one honest fact and a smaller thing you could do instead."
            />
            <div className="mt-8 max-w-sm">
              <PauseMock />
            </div>
          </div>
          <div>
            <SectionHead
              eyebrow="Streaks that don't scold"
              title="Five good days a week counts."
              body="Rest days are part of the plan, a missed day never resets you, and 7-day challenges keep it interesting."
            />
            <div className="mt-8 max-w-sm">
              <StreakMock />
            </div>
          </div>
        </div>
      </Section>

      {/* Household */}
      <Section>
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.25fr] lg:gap-14">
          <SectionHead
            eyebrow="For two"
            title="Money and Home, shared."
            muted="Everything else stays yours."
            body="Invite a partner. They get Money and Home only: budgets, bills, purchases to approve, shared lists and chores. Your days, tasks and notes stay private."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyMock />
            <HomeListMock />
          </div>
        </div>
      </Section>

      {/* Everything */}
      <Section tinted>
        <SectionHead
          eyebrow="Everything in one place"
          title="All connected."
          muted="A timer knows its task, a task knows its project, and Today shows only what matters now."
        />
        <ul className="mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-xl sm:grid-cols-2 lg:grid-cols-3" style={{ background: "var(--border-soft)", border: "1px solid var(--border-soft)" }}>
          {everything.map(([name, line]) => (
            <li key={name} className="px-5 py-4" style={{ background: "var(--bg-page)" }}>
              <p className="text-[0.9375rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
                {name}
              </p>
              <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {line}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      {/* CTA */}
      <section style={{ borderTop: "1px solid var(--border-faint)" }}>
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-6 py-16 sm:flex-row sm:items-center sm:justify-between sm:px-10 sm:py-24">
          <h2
            className="text-[1.75rem] font-semibold leading-[1.15] tracking-tight sm:text-[2.25rem]"
            style={{ color: "var(--text)" }}
          >
            Plan less. Log less.
            <br />
            <span style={{ color: "var(--text-muted)" }}>Know more about your days.</span>
          </h2>
          <Link href="/login" className="btn-ink w-full shrink-0 sm:w-auto">
            Sign in
            <span className="ml-2">
              <ArrowRight />
            </span>
          </Link>
        </div>
      </section>

      <footer style={{ borderTop: "1px solid var(--border-faint)" }}>
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5 sm:px-10">
          <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            Aucosto · Invite only
          </p>
          <Link
            href="/login"
            className="text-[0.8125rem] font-medium hover:underline"
            style={{ color: "var(--text-muted)" }}
          >
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
