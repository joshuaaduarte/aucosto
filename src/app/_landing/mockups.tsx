// Drawn previews of the app for the public landing page.
//
// These are static, made-up screens built from the app's own tokens so they
// follow light/dark mode and never show anyone's real data. Keep names
// generic (no real people, places or amounts from the owner's account).

import { categoryColor } from "@/lib/time-categories";

const card = {
  background: "var(--bg-page)",
  border: "1px solid var(--border-soft)",
} as const;

export function MockCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl p-4 sm:p-5 ${className}`}
      style={{ ...card, boxShadow: "0 12px 32px -18px rgba(0,0,0,0.18)" }}
      aria-hidden
    >
      {children}
    </div>
  );
}

function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ background: color, width: size, height: size }}
    />
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="text-[0.625rem] font-medium uppercase tracking-wider"
      style={{ color: "var(--text-faint)" }}
    >
      {children}
    </p>
  );
}

function Pill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "accent" | "positive";
}) {
  const styles = {
    neutral: { background: "var(--bg-tint-strong)", color: "var(--text-muted)" },
    accent: { background: "var(--accent-tint)", color: "var(--accent-strong)" },
    positive: { background: "var(--positive-tint)", color: "var(--positive)" },
  }[tone];
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-1 text-[0.6875rem] font-medium"
      style={styles}
    >
      {children}
    </span>
  );
}

/* ── Hero: the Today screen on a phone ─────────────────────────────── */

// One believable moment, at noon: up at 6:00, workout 6:30 to 7:05, coffee
// 7:06 to 7:18, drive 7:20 to 7:44, deep work since 7:45 that was planned to
// end at 11:45. Keep the numbers adding up: 6h awake = 5h 14m tracked + 12m
// out + 34m unknown, so 90% accounted for.
const stripSegments: { minutes: number; cat?: string; seen?: boolean }[] = [
  { minutes: 30 },
  { minutes: 35, cat: "exercise" },
  { minutes: 1 },
  { minutes: 12, cat: "eating", seen: true },
  { minutes: 2 },
  { minutes: 24, cat: "commute" },
  { minutes: 1 },
  { minutes: 255, cat: "work" },
];

type Row = { time: string; title: string; cat: string; planned?: string; state?: "done" | "now" | "next" };

const todayRows: Row[] = [
  { time: "6:30", title: "Workout", cat: "exercise", state: "done" },
  { time: "7:20", title: "Commute", cat: "commute", planned: "7:15", state: "done" },
  { time: "7:45", title: "Deep work", cat: "work", state: "now" },
  { time: "12:00", title: "Lunch", cat: "eating", planned: "11:45", state: "next" },
  { time: "5:30", title: "Dog walk", cat: "exercise", state: "next" },
];

export function PhoneToday() {
  return (
    <div
      className="relative mx-auto w-[300px] rounded-[2.75rem] p-2.5 sm:w-[320px]"
      style={{
        background: "#1C1C1E",
        boxShadow:
          "0 0 0 1px rgba(255,255,255,0.08), 0 30px 80px -30px rgba(0,0,0,0.45)",
      }}
      aria-hidden
    >
      <div
        className="relative overflow-hidden rounded-[2.25rem] px-4 pb-5 pt-9"
        style={{ background: "var(--bg-app)" }}
      >
        <div
          className="absolute left-1/2 top-2.5 h-[22px] w-[88px] -translate-x-1/2 rounded-full"
          style={{ background: "#1C1C1E" }}
        />
        <p
          className="text-[0.6875rem] font-medium"
          style={{ color: "var(--text-faint)" }}
        >
          Monday, March 8
        </p>
        <p className="mt-0.5 text-[1.25rem] font-semibold tracking-tight" style={{ color: "var(--text)" }}>
          Today
        </p>

        {/* Day strip: where the day went */}
        <div className="mt-3 rounded-xl p-3" style={card}>
          <p className="tabular text-[1.5rem] font-semibold leading-none tracking-tight" style={{ color: "var(--text)" }}>
            90%
            <span className="ml-1.5 text-[0.75rem] font-medium tracking-normal" style={{ color: "var(--text-muted)" }}>
              of today accounted for
            </span>
          </p>
          <div className="mt-2.5 flex h-6 overflow-hidden rounded" style={{ background: "var(--bg-tint-strong)" }}>
            {stripSegments.map((segment, index) => (
              <span
                key={index}
                style={{
                  width: `${(segment.minutes / 360) * 100}%`,
                  background: segment.cat ? categoryColor(segment.cat) : "transparent",
                  opacity: segment.seen ? 0.45 : 1,
                }}
              />
            ))}
          </div>
          <p className="tabular mt-2 text-[0.6875rem]" style={{ color: "var(--text-muted)" }}>
            Tracked 5h 14m · Out 12m · Unknown 34m
          </p>
        </div>

        {/* Now */}
        <div className="mt-3 rounded-xl p-3" style={card}>
          <div className="flex items-center gap-1.5">
            <span className="ink-pulse inline-block h-1.5 w-1.5 rounded-full" style={{ background: "var(--accent)" }} />
            <Label>Now</Label>
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <p className="text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
              Deep work
            </p>
            <p className="tabular font-mono text-[0.8125rem]" style={{ color: "var(--accent-strong)" }}>
              4:15:20
            </p>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }}>
            <div className="h-full w-full rounded-full" style={{ background: "var(--accent)" }} />
          </div>
          <p className="mt-2 text-[0.6875rem]" style={{ color: "var(--text-muted)" }}>
            Running 15 min long. Lunch can move to 12:00.
          </p>
          <div className="mt-2 flex gap-1.5">
            <Pill tone="accent">Shift the rest</Pill>
            <Pill>Keep my times</Pill>
          </div>
        </div>

        {/* Day */}
        <div className="mt-3 rounded-xl px-3 py-2" style={card}>
          {todayRows.map((r) => (
            <div
              key={r.title}
              className="flex items-center gap-2 py-1.5"
              style={{ opacity: r.state === "done" ? 0.6 : 1 }}
            >
              <span className="tabular w-9 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                {r.time}
              </span>
              <Dot color={categoryColor(r.cat)} size={7} />
              <span
                className="flex-1 truncate text-[0.75rem] font-medium"
                style={{
                  color: "var(--text)",
                  textDecoration: r.state === "done" ? "line-through" : undefined,
                }}
              >
                {r.title}
              </span>
              {r.planned && r.planned !== r.time ? (
                <span className="text-[0.625rem]" style={{ color: "var(--text-faint)" }}>
                  plan {r.planned}
                </span>
              ) : null}
            </div>
          ))}
        </div>

        {/* For you */}
        <div className="mt-3 rounded-xl px-3 py-2.5" style={card}>
          <div className="flex items-center justify-between">
            <Label>Did these happen?</Label>
            <span className="text-[0.625rem]" style={{ color: "var(--text-faint)" }}>
              1
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <p className="truncate text-[0.75rem]" style={{ color: "var(--text)" }}>
              Coffee shop, 7:06 to 7:18
            </p>
            <Pill tone="positive">Yes</Pill>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Effortless capture ───────────────────────────────────────────── */

export function TellClaudeMock() {
  return (
    <MockCard>
      <div className="flex justify-end">
        <p
          className="max-w-[85%] rounded-2xl rounded-br-md px-3 py-2 text-[0.8125rem]"
          style={{ background: "var(--text)", color: "var(--bg-page)" }}
        >
          done with the gym, heading in to work
        </p>
      </div>
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center gap-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          <Dot color={categoryColor("exercise")} size={7} />
          <span style={{ color: "var(--text)" }}>Workout</span>
          <span className="tabular ml-auto">6:02 to 7:05</span>
        </div>
        <div className="flex items-center gap-2 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          <Dot color={categoryColor("commute")} size={7} />
          <span style={{ color: "var(--text)" }}>Commute</span>
          <span className="tabular ml-auto" style={{ color: "var(--accent-strong)" }}>
            started 7:08
          </span>
        </div>
      </div>
      <p className="mt-3 text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
        Added for you · Undo
      </p>
    </MockCard>
  );
}

export function PhoneNoticesMock() {
  const trips = [
    { kind: "Drive", time: "7:20 to 7:44", as: "Commute", cat: "commute" },
    { kind: "Walk", time: "5:46 to 6:18", as: "Dog walk", cat: "exercise" },
    { kind: "Arrived", time: "8:02", as: "Gym, timer started", cat: "exercise" },
  ];
  return (
    <MockCard>
      <Label>From your phone</Label>
      <div className="mt-2 space-y-2">
        {trips.map((t) => (
          <div key={t.kind} className="flex items-center gap-2">
            <Dot color={categoryColor(t.cat)} size={7} />
            <div className="min-w-0 flex-1">
              <p className="text-[0.75rem] font-medium" style={{ color: "var(--text)" }}>
                {t.kind} <span className="tabular font-normal" style={{ color: "var(--text-muted)" }}>{t.time}</span>
              </p>
              <p className="text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                Logged as {t.as}
              </p>
            </div>
          </div>
        ))}
      </div>
    </MockCard>
  );
}

export function OneTapMock() {
  return (
    <MockCard>
      <Label>Quiet morning? Here&apos;s your usual</Label>
      <div className="mt-2 space-y-1.5">
        {[
          ["6:00", "Workout", "exercise"],
          ["7:15", "Commute", "commute"],
          ["7:45", "Deep work", "work"],
        ].map(([t, n, c]) => (
          <div key={n} className="flex items-center gap-2 text-[0.75rem]">
            <span className="tabular w-9" style={{ color: "var(--text-faint)" }}>
              {t}
            </span>
            <Dot color={categoryColor(c)} size={7} />
            <span style={{ color: "var(--text)" }}>{n}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-1.5">
        <Pill tone="accent">Log 3 · 5h 30m</Pill>
        <Pill>Not now</Pill>
      </div>
    </MockCard>
  );
}

/* ── Three layers ─────────────────────────────────────────────────── */

type Block = { start: number; end: number; cat: string; label?: string };

// Hours from 6:00 to 22:00 (16 hours) as percentages.
const pct = (h: number) => `${((h - 6) / 16) * 100}%`;
const width = (b: Block) => `${((b.end - b.start) / 16) * 100}%`;

const planned: Block[] = [
  { start: 6, end: 7, cat: "exercise", label: "Gym" },
  { start: 7.25, end: 7.75, cat: "commute" },
  { start: 7.75, end: 12, cat: "work", label: "Deep work" },
  { start: 12, end: 12.75, cat: "eating" },
  { start: 13, end: 17, cat: "work", label: "Meetings" },
  { start: 17.5, end: 18, cat: "exercise" },
  { start: 19, end: 20.5, cat: "reading", label: "Read" },
];
const actual: Block[] = [
  { start: 6.05, end: 7.1, cat: "exercise", label: "Gym" },
  { start: 7.33, end: 7.75, cat: "commute" },
  { start: 7.75, end: 12.4, cat: "work", label: "Deep work" },
];
const live: Block[] = [
  { start: 12.4, end: 13.1, cat: "eating" },
  { start: 13.1, end: 17, cat: "work", label: "Meetings" },
  { start: 17.75, end: 18.25, cat: "exercise" },
  { start: 19, end: 20.5, cat: "reading", label: "Read" },
];

function Lane({ name, blocks, faded }: { name: string; blocks: Block[]; faded?: boolean }) {
  return (
    <div className="grid grid-cols-[3.75rem_1fr] items-center gap-2 sm:grid-cols-[4.5rem_1fr]">
      <p className="text-[0.6875rem] font-medium" style={{ color: "var(--text-muted)" }}>
        {name}
      </p>
      <div className="relative h-7 rounded-md" style={{ background: "var(--bg-tint)" }}>
        {blocks.map((b) => (
          <div
            key={`${b.start}-${b.cat}`}
            className="absolute top-1 bottom-1 overflow-hidden rounded px-1 text-[0.5625rem] font-medium leading-5 text-white"
            style={{
              left: pct(b.start),
              width: width(b),
              background: categoryColor(b.cat),
              opacity: faded ? 0.45 : 1,
            }}
          >
            <span className="hidden truncate sm:inline">{b.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ThreeLayersMock() {
  return (
    <MockCard className="relative">
      <div className="space-y-2">
        <Lane name="Planned" blocks={planned} faded />
        <Lane name="Actual" blocks={actual} />
        <Lane name="Rest of day" blocks={live} faded />
      </div>
      <div className="grid grid-cols-[3.75rem_1fr] gap-2 sm:grid-cols-[4.5rem_1fr]">
        <span />
        <div className="relative mt-1.5 flex justify-between text-[0.5625rem] tabular" style={{ color: "var(--text-faint)" }}>
          <span>6a</span>
          <span>10a</span>
          <span>2p</span>
          <span>6p</span>
          <span>10p</span>
        </div>
      </div>
      <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        Deep work ran 25 min long. <span style={{ color: "var(--text)" }}>Lunch and the walk slide; meetings stay put.</span>
      </p>
    </MockCard>
  );
}

/* ── Lists that tend themselves ───────────────────────────────────── */

export function DoListMock() {
  const rows = [
    { t: "Renew passport", chip: "due Fri", tone: "accent" as const },
    { t: "Water plants", chip: "every Sun", tone: "neutral" as const },
    { t: "Return the jacket", chip: "moved to Someday", tone: "neutral" as const },
  ];
  return (
    <MockCard>
      <Label>Do list</Label>
      <div className="mt-2 space-y-2">
        {rows.map((r) => (
          <div key={r.t} className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ border: "1.5px solid var(--border)" }} />
            <span className="flex-1 truncate text-[0.75rem]" style={{ color: "var(--text)" }}>
              {r.t}
            </span>
            <Pill tone={r.tone}>{r.chip}</Pill>
          </div>
        ))}
      </div>
    </MockCard>
  );
}

export function FitTasksMock() {
  return (
    <MockCard>
      <Label>Fit them in</Label>
      <div className="mt-2 space-y-1.5">
        {[
          ["2:30", "Call the bank", "15m"],
          ["2:45", "Book dentist", "10m"],
          ["4:15", "Email landlord", "20m"],
        ].map(([t, n, d]) => (
          <div key={n} className="flex items-center gap-2 text-[0.75rem]">
            <span className="tabular w-9" style={{ color: "var(--text-faint)" }}>
              {t}
            </span>
            <span className="flex-1" style={{ color: "var(--text)" }}>
              {n}
            </span>
            <span className="tabular" style={{ color: "var(--text-faint)" }}>
              {d}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3">
        <Pill tone="accent">Add all three</Pill>
      </div>
    </MockCard>
  );
}

export function PeopleMock() {
  return (
    <MockCard>
      <Label>People</Label>
      <div className="mt-2 flex items-center gap-2.5">
        <span
          className="flex h-7 w-7 items-center justify-center rounded-full text-[0.6875rem] font-semibold"
          style={{ background: "var(--accent-tint)", color: "var(--accent-strong)" }}
        >
          S
        </span>
        <div className="min-w-0">
          <p className="text-[0.75rem] font-medium" style={{ color: "var(--text)" }}>
            Saw Sam today
          </p>
          <p className="text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
            from &ldquo;Lunch with Sam&rdquo;
          </p>
        </div>
      </div>
      <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        It&apos;s been 5 weeks since you talked to Jordan.
      </p>
    </MockCard>
  );
}

/* ── Phone time + streaks ─────────────────────────────────────────── */

export function PauseMock() {
  return (
    <MockCard className="text-center">
      <p className="text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
        Before you open it
      </p>
      <p className="mt-1 text-[1.5rem] font-semibold tabular tracking-tight" style={{ color: "var(--text)" }}>
        6th open today
      </p>
      <p className="mt-1 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        48 minutes so far. You put off &ldquo;Update resume&rdquo; twice.
      </p>
      <div className="mt-3 flex justify-center gap-1.5">
        <Pill tone="accent">Do 5 min instead</Pill>
        <Pill>Open anyway in 20s</Pill>
      </div>
    </MockCard>
  );
}

export function StreakMock() {
  const days = [
    ["M", "on"],
    ["T", "on"],
    ["W", "rest"],
    ["T", "on"],
    ["F", "on"],
    ["S", "on"],
    ["S", "today"],
  ];
  return (
    <MockCard>
      <div className="flex items-baseline justify-between">
        <Label>This week</Label>
        <span className="text-[0.6875rem]" style={{ color: "var(--text-muted)" }}>
          5 of 7 · week 9
        </span>
      </div>
      <div className="mt-2.5 flex justify-between">
        {days.map(([d, s], i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <span
              className="h-6 w-6 rounded-full"
              style={{
                background:
                  s === "on" ? "var(--accent)" : s === "rest" ? "var(--bg-tint-strong)" : "transparent",
                border: s === "today" ? "1.5px dashed var(--accent)" : undefined,
              }}
            />
            <span className="text-[0.5625rem]" style={{ color: "var(--text-faint)" }}>
              {d}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        Challenge: in bed by 10, <span style={{ color: "var(--text)" }}>day 4 of 7</span>.
      </p>
    </MockCard>
  );
}

/* ── Household ────────────────────────────────────────────────────── */

export function MoneyMock() {
  return (
    <MockCard>
      <Label>Left this week</Label>
      <p className="mt-1 text-[1.5rem] font-semibold tabular tracking-tight" style={{ color: "var(--text)" }}>
        $312
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-tint-strong)" }}>
        <div className="h-full w-[58%] rounded-full" style={{ background: "var(--positive)" }} />
      </div>
      <div className="mt-3 flex items-center justify-between text-[0.75rem]">
        <span style={{ color: "var(--text)" }}>Needs you</span>
        <span style={{ color: "var(--text-muted)" }}>3 suggested from a statement</span>
      </div>
    </MockCard>
  );
}

export function HomeListMock() {
  return (
    <MockCard>
      <Label>Groceries</Label>
      <div className="mt-2 space-y-1.5">
        {[
          ["Oat milk", false],
          ["Eggs", true],
          ["Dog food", false],
        ].map(([n, done]) => (
          <div key={n as string} className="flex items-center gap-2 text-[0.75rem]">
            <span
              className="h-3.5 w-3.5 rounded"
              style={{
                border: "1.5px solid var(--border)",
                background: done ? "var(--text-faint)" : undefined,
              }}
            />
            <span
              style={{
                color: done ? "var(--text-faint)" : "var(--text)",
                textDecoration: done ? "line-through" : undefined,
              }}
            >
              {n}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        Trash night: your turn
      </p>
    </MockCard>
  );
}
