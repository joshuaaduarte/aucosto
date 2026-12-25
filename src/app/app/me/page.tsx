// Mini Josh's own page, top to bottom: his room in 3D with him living in it
// (models made in Blender, public/mini-me/; the camera starts close on him),
// three tiles (mood, parts, level), a "Right now" card (what he's doing and
// why, one fact + one fix, the focus project), then one switch between
// Today (what helps and hurts him), Build (parts, stations, room things),
// Closet and Unlocks, and "How it works".
// Owner only (a household partner is sent home; path rules block it too).
//
// Rules: src/lib/mini-me.ts. Loader: src/lib/mini-me-data.ts. Tone: one fact
// and one way back for each part of the day, never a lecture. Levels only go
// up; he never dies.

import Link from "next/link";
import { redirect } from "next/navigation";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import type { Vital, VitalStatus } from "@/lib/mini-me";
import { loadMiniMe } from "@/lib/mini-me-data";
import { MOOD_BACKDROP, moodPicture, roomPieces } from "@/lib/mini-me-look";
import { ANA_LABEL } from "@/lib/mini-me-routine";
import { requireViewerContext } from "@/lib/viewer-context";
import { LowDaySwitch } from "../_components/low-day-card";
import { getMiniLayout } from "@/lib/services/mini-me";
import { BuildRoom } from "./_components/build-room";
import { FocusProject } from "./_components/focus-project";
import { MiniJoshLive } from "./_components/mini-josh-live";
import { MiniMeFixButton } from "./_components/mini-me-fix-button";
import { Card, PageHeader, SectionLabel, StatGrid, StatTile } from "@/components/ui";
import { MiniTabs } from "./_components/mini-tabs";
import { Why } from "@/components/ui/why";
import type { AdviceId } from "@/lib/research";

export const dynamic = "force-dynamic";

const STATUS: Record<VitalStatus, { label: string; bg: string; fg: string }> = {
  ok: { label: "Good", bg: "#e7f3e8", fg: "#2f6b3a" },
  slipping: { label: "Slipping", bg: "#fbeedd", fg: "#8a5200" },
  paused: { label: "Paused", bg: "#eceaf6", fg: "#4b4680" },
  unknown: { label: "No data", bg: "var(--bg-hover)", fg: "var(--text-muted)" },
  setup: { label: "Not set up", bg: "var(--bg-hover)", fg: "var(--text-muted)" },
};

function StatusPill({ status }: { status: VitalStatus }) {
  const s = STATUS[status];
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold"
      style={{ background: s.bg, color: s.fg }}
    >
      {s.label}
    </span>
  );
}

/** The research behind a row, where there is any (src/lib/research.ts). */
const WHY: Partial<Record<Vital["key"], AdviceId>> = {
  phone: "phone-time",
  sleep: "sleep-length",
  move: "steps",
  food: "meal-gap",
  habits: "miss-twice",
};

function VitalRow({ vital }: { vital: Vital }) {
  return (
    <li className="flex gap-3 py-3" data-testid={`vital-${vital.key}`}>
      <span className="mt-0.5 text-[1.25rem] leading-none" aria-hidden>
        {vital.icon}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.9375rem] font-semibold" style={{ color: "var(--text)" }}>
            {vital.label}
          </span>
          <StatusPill status={vital.status} />
        </div>
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {vital.value}
        </p>
        <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          On him: {vital.shows} · {vital.source}
        </p>
        {WHY[vital.key] ? <Why id={WHY[vital.key]!} /> : null}
        {vital.fix ? (
          <div className="pt-1">
            <MiniMeFixButton fix={vital.fix} variant="ghost" testId={`vital-fix-${vital.key}`} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

export default async function MiniMePage() {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);

  const [view, layout] = await Promise.all([
    loadMiniMe({
      userId: context.effectiveUserId,
      financeUserId: context.financeUserId ?? context.effectiveUserId,
      financeVisible: context.financeVisible,
    }),
    getMiniLayout(context.effectiveUserId),
  ]);

  if (!view) {
    return (
      <div className="space-y-4">
        <PageHeader title="Mini Josh" />
        <p style={{ color: "var(--text-muted)" }}>He couldn&apos;t load just now. Try again in a minute.</p>
      </div>
    );
  }

  const { level, focus, routine, workshop } = view;
  const pieces = roomPieces({
    stage: view.stage,
    slips: view.slips,
    unlocks: view.unlocks,
    building: focus.building,
    owned: focus.owned,
    made: workshop.flatMap((w) => w.made.map((m) => m.key)),
  });
  const loop = [...new Set(routine.cycle.filter((a) => a.key !== "waving").map((a) => a.label))];
  const pct = level.span > 0 ? Math.round((level.into / level.span) * 100) : 100;

  return (
    <div className="space-y-6" data-testid="mini-me-page">
      <PageHeader title="Mini Josh" eyebrow={`Level ${level.level} · ${focus.building ? "Focused" : view.stageName}`} />

      <div
        className="relative aspect-[1/1] w-full overflow-hidden rounded-2xl border sm:aspect-[16/10]"
        style={{ borderColor: "var(--border-soft)", background: MOOD_BACKDROP[view.mood] }}
        data-testid="mini-me-room"
      >
        <MiniJoshLive
          mood={view.mood}
          stage={view.stage}
          building={focus.building}
          pieces={pieces}
          picture={moodPicture(view.mood, focus.owned)}
          label={`Mini Josh in his room: ${routine.now.label}`}
          cycle={routine.cycle}
          scene={routine.scene}
          outfit={routine.outfit}
          ana={routine.ana}
          layout={layout}
        />
      </div>

      <StatGrid columns={3} aria-label="How he's doing" data-testid="mini-me-stats">
        <StatTile label="Mood" value={focus.building ? "Focused" : view.stageName} data-testid="mini-stat-mood" />
        <StatTile label="Parts" value={`⚙️ ${focus.parts}`} hint="Spend in Build" data-testid="mini-stat-parts" />
        <StatTile
          label="Level"
          value={level.level}
          hint={
            <span className="block">
              <span className="mb-1 mt-1 block h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
                <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: "var(--accent)" }} />
              </span>
              {level.toNext} to level {level.level + 1}
            </span>
          }
          data-testid="mini-stat-level"
        />
      </StatGrid>

      <Card as="section" className="space-y-3" data-testid="mini-me-now">
        <div className="space-y-1">
          <SectionLabel as="h2">Right now</SectionLabel>
          <p className="text-[1.125rem] font-semibold" style={{ color: "var(--text)" }}>
            {routine.now.label}
          </p>
          <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
            {routine.reason}.
            {routine.live
              ? " He stays with it until that changes."
              : loop.length > 1
                ? ` Today he goes between: ${loop.map((l) => l.charAt(0).toLowerCase() + l.slice(1)).join(", ")}.`
                : ""}
          </p>
          {routine.ana ? (
            <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }} data-testid="mini-me-ana">
              💛 {ANA_LABEL[routine.ana]}.
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <p className="text-[0.875rem] leading-snug" style={{ color: "var(--text)" }} data-testid="mini-me-page-fact">
            {view.fact.replace(/ more below\.$/, " more under Today.")}
          </p>
          {view.fix ? <MiniMeFixButton fix={view.fix} testId="mini-me-page-fix" /> : null}
        </div>
        <FocusProject
          focus={focus}
          showStart={!(view.fix?.kind === "action" && view.fix.action === "start_focus")}
        />
      </Card>

      <MiniTabs
        tabs={[
          {
            value: "today",
            label: "Today",
            content: (
              <div className="space-y-4">
                <Card as="section" padding="none" className="px-4">
                  <SectionLabel as="h2" className="pt-3">
                    What helps and hurts him today
                  </SectionLabel>
                  <ul className="divide-y" style={{ borderColor: "var(--border-soft)" }}>
                    {view.vitals.map((vital) => (
                      <VitalRow key={vital.key} vital={vital} />
                    ))}
                  </ul>
                </Card>
                {view.lowDay ? (
                  <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                    Low day is on: food and money wait until tomorrow.{" "}
                    <Link href="/app" className="underline">
                      Back to Today
                    </Link>
                  </p>
                ) : (
                  <LowDaySwitch />
                )}
              </div>
            ),
          },
          {
            value: "build",
            label: "Build",
            content: <BuildRoom part="build" focus={focus} workshop={workshop} fit={view.fit} />,
          },
          {
            value: "closet",
            label: "Closet",
            content: <BuildRoom part="closet" focus={focus} workshop={workshop} fit={view.fit} />,
          },
          {
            value: "unlocks",
            label: "Unlocks",
            content: (
              <section className="space-y-3" data-testid="mini-unlocks">
                <div className="flex items-baseline justify-between gap-3">
                  <SectionLabel as="h2">His room grows with you</SectionLabel>
                  <span className="text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
                    Level {level.level} · {level.toNext} to go
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--accent)" }} />
                </div>
                <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  Points come from things done: a timer finished, a habit, a task, a meal logged, money caught up. Levels never go down.
                </p>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {view.unlockList.map((u) => (
                    <li
                      key={u.key}
                      className="flex items-center gap-2 rounded-lg border px-3 py-2"
                      style={{ borderColor: "var(--border-soft)", opacity: u.unlocked ? 1 : 0.55 }}
                      data-testid={`unlock-${u.key}`}
                    >
                      <span className="text-[1.25rem]" aria-hidden>
                        {u.unlocked ? u.icon : "🔒"}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[0.8125rem] font-medium" style={{ color: "var(--text)" }}>
                          {u.name}
                        </span>
                        <span className="block text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
                          {u.unlocked ? "In his room" : u.when}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          },
        ]}
      />

      <Card as="details" padding="sm" className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        <summary className="cursor-pointer font-semibold" style={{ color: "var(--text)" }}>
          How it works
        </summary>
        <div className="mt-2 space-y-2">
          <p>
            Phone time on your watched apps sets his mood: Bright under 30 minutes, then Good, Drifting, Zoned out, and Running on empty past 3 hours. After 9 PM counts double. Every 2 minutes of tracked time takes 1 back, and each task you finish takes 5. He gets tired, never gross, and his room dims with him.
          </p>
          <p>
            Everything else leaves its own sign in his room: coffee cups on the sill after short sleep, dusty shoes when you haven&apos;t moved, a takeout box when nothing&apos;s been eaten for 6 hours, drooping plants when a focus habit is missed twice in a row, bills on the wall when money waits in Needs you. Teeth not brushed pulls his mood down a notch.
          </p>
          <p>
            He follows your day. A running timer puts him at the matching spot (work at his desk, anything with &ldquo;print&rdquo; at the 3D printer, &ldquo;wood&rdquo; or &ldquo;DIY&rdquo; at the woodshop, reading in the bean bag, a workout stretching). A watched app open on your phone has him scrolling on his bed. After 9:30 PM he&apos;s asleep. The rest is free time: he walks between the things he has, and the more phone time today, the more scrolling breaks he takes.
          </p>
          <p>
            He goes where you are, too. Work at the office (your work place, or a work timer on a weekday between 8 and 5:30 that isn&apos;t Dash) puts him at an office desk, whiteboard and meetings. A commute or drive timer, or just leaving a place, puts him in his car. A run or a walk takes him to the park, with Arlo on a dog walk. PJs come on at 8:30 PM, workout clothes for a workout, and otherwise he wears what you picked in his closet.
          </p>
          <p>
            Every task you finish earns 2 parts and every habit 1. A focus timer earns 5 parts for each 25 minutes off your watched apps (1 per 5 minutes if it ends sooner); open a watched app mid-timer and he drops the drone he was building. Parts build stations and buy room things and outfits. Once a station is built, tasks and habits you finish count toward what he makes there, and it goes on the shelf over his bed.
          </p>
          <p>Food and teeth only count once you&apos;ve set them up. A low day pauses food and money. Sleep resets most of it overnight.</p>
        </div>
      </Card>
    </div>
  );
}
