// Mini Josh's own page, top to bottom: his apartment in 3D with him living in
// it (five rooms made in Blender, public/mini-me/; the camera starts close on
// him), a bar to join him when he's on your plan without you, and, when he has
// earned something, a present to open; what he's working
// toward (next step, the build under way, this week's surprise); three tiles;
// a "Right now" card (what he's doing and why, one fact + one fix, the focus
// block); then one switch between Today (what helps and hurts him), Builds,
// Shop and Journey, and "How it works".
// Owner only (a household partner is sent home; path rules block it too).
//
// Rules: src/lib/mini-me.ts (mood), src/lib/mini-me-earning.ts (what he
// earns). Loader: src/lib/mini-me-data.ts. Tone: one fact and one way back
// for each part of the day, never a lecture. Nothing opened is ever lost.

import Link from "@/components/app-link";
import { redirect } from "next/navigation";
import { preload } from "react-dom";
import { after } from "next/server";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import type { Vital, VitalStatus } from "@/lib/mini-me";
import { bankMiniWeeks, loadMiniMe } from "@/lib/mini-me-data";
import { hoursLabel, MAX_BLOCKS_A_DAY } from "@/lib/mini-me-earning";
import { artUrl } from "@/lib/mini-me-art";
import { firstArt, MOOD_BACKDROP, moodPicture, roomPieces } from "@/lib/mini-me-look";
import { PLACE_WORDS } from "@/lib/mini-me-rooms";
import { ANA_LABEL } from "@/lib/mini-me-routine";
import { STEPS_TARGET } from "@/lib/health-guide";
import { requireViewerContext } from "@/lib/viewer-context";
import { LowDaySwitch } from "../_components/low-day-card";
import { getMiniLayout } from "@/lib/services/mini-me";
import { Builds, Shop, StartSwitch } from "./_components/build-room";
import { FocusProject } from "./_components/focus-project";
import { Journey } from "./_components/journey";
import { MiniMeFixButton } from "./_components/mini-me-fix-button";
import { Card, PageHeader, SectionLabel, StatGrid, StatTile } from "@/components/ui";
import { MiniRoom } from "./_components/mini-room";
import { MiniTabs } from "./_components/mini-tabs";
import { Why } from "@/components/ui/why";
import type { AdviceId } from "@/lib/research";
import { NextUp } from "./_components/next-up";
import { Rooms } from "./_components/rooms";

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

  const ownerId = context.effectiveUserId;
  after(() => bankMiniWeeks(ownerId).catch((error) => console.error("[mini-me] saving weeks failed", error)));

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

  const { focus, routine, earning } = view;
  const pieces = roomPieces({
    stage: view.stage,
    slips: view.slips,
    building: focus.building,
    owned: earning.owned,
    has: earning.has,
    hoodie: view.hoodie,
  });
  // The room he's in and he himself start down with the page, not after its scripts.
  for (const name of firstArt(routine.scene, view.face, routine.cycle[0]?.key === "sleeping"))
    preload(artUrl(name), { as: "fetch", crossOrigin: "anonymous" });
  const { build } = earning;
  const loop = [...new Set(routine.cycle.filter((a) => a.key !== "waving").map((a) => a.label))];

  return (
    <div className="space-y-6" data-testid="mini-me-page">
      <PageHeader title="Mini Josh" eyebrow={routine.alone?.level === 2 ? "Missing you" : focus.building ? "Focused" : view.stageName} />

      <MiniRoom
        ready={earning.ready}
        frameStyle={{ borderColor: "var(--border-soft)", background: MOOD_BACKDROP[view.face] }}
        mood={view.face}
        stage={view.stage}
        building={focus.building}
        pieces={pieces}
        picture={moodPicture(view.face, focus.owned)}
        label={`Mini Josh ${PLACE_WORDS[routine.scene]}: ${routine.now.label}`}
        routine={routine}
        anaHome={view.anaHome}
        layout={layout}
        wip={build && build.done > 0 && !build.finished ? { build: build.key, place: build.place, pct: build.pct } : null}
      />

      <NextUp earning={earning} />

      <Rooms rooms={earning.rooms} hours={earning.hours} next={earning.next} />

      <StatGrid columns={3} aria-label="How he's doing" data-testid="mini-me-stats">
        <StatTile label="Mood" value={focus.building ? "Focused" : view.stageName} data-testid="mini-stat-mood" />
        <StatTile
          label="Focus"
          value={hoursLabel(earning.hours)}
          hint={`${Math.min(earning.blocksToday, MAX_BLOCKS_A_DAY)} ${earning.blocksToday === 1 ? "block" : "blocks"} today`}
          data-testid="mini-stat-focus"
        />
        <StatTile label="Parts" value={`⚙️ ${focus.parts}`} hint="Spend in Shop" data-testid="mini-stat-parts" />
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
          blocksToday={earning.blocksToday}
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
          { value: "builds", label: "Builds", content: <Builds earning={earning} /> },
          { value: "shop", label: "Shop", content: <Shop focus={focus} fit={view.fit} /> },
          { value: "journey", label: "Journey", content: <Journey earning={earning} /> },
        ]}
      />

      <Card as="details" padding="sm" className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
        <summary className="cursor-pointer font-semibold" style={{ color: "var(--text)" }}>
          How it works
        </summary>
        <div className="mt-2 space-y-2">
          <p>
            Phone time on your watched apps sets his mood: Bright under 30 minutes, then Good, Drifting, Zoned out, and Running on empty past 3 hours. After 9 PM counts double. Every 2 minutes of tracked time takes 1 back, and each task you finish takes 5. He gets tired, never gross, and his place dims with him.
          </p>
          <p>
            Everything else leaves its own sign at home: coffee cups on the sill after short sleep, dusty shoes when you haven&apos;t moved, a takeout box when nothing&apos;s been eaten for 6 hours, drooping plants when a focus habit is missed twice in a row, bills on the wall when money waits in Needs you. Teeth not brushed pulls his mood down a notch.
          </p>
          <p>
            He does what your day says, in the room it belongs to: a running timer first, then the block on your calendar, then his own free time. Work, printing and woodworking happen up in the loft, cooking and meals in the kitchen, reading and rest in the living room, teeth and showers in the bathroom. After 9:30 PM he&apos;s in bed. He never sits on his phone. If you open a watched app he carries on without you, and he minds. Join him starts the timer for the block he&apos;s on.
          </p>
          <p>
            Every room has something to work for. Focus hours open the big things, wherever they stand, and fill the loft. The other four grow from their own good days: the living room from days you move (10 minutes of walking or exercise, a workout, or {STEPS_TARGET.toLocaleString("en-US")} steps), the kitchen from days with a meal logged, the bedroom from nights of 7 hours, the bathroom from days you brush. A missed day takes nothing away.
          </p>
          <p>
            He goes where you are, too. Work at the office (your work place, or a work timer on a weekday between 8 and 5:30 that isn&apos;t Dash) puts him at an office desk, whiteboard and meetings. A commute or drive timer, or just leaving a place, puts him in his car. A run or a walk takes him to the park, with Arlo on a dog walk. PJs come on at 8:30 PM, workout clothes for a workout, and otherwise he wears what you picked in his closet.
          </p>
          <p>
            He started with a folding table and moving boxes, and focus opens the rest. 25 minutes on a running timer without opening a watched app is one clean block. Blocks add up for good and are never spent. If you open a watched app, only that block is lost. Up to {`${MAX_BLOCKS_A_DAY} blocks`} a day count, your day job included. Time typed in afterwards doesn&apos;t, and neither does anything between 9:30 PM and 4:30 AM.
          </p>
          <p>
            Tasks build things, one at a time, from the Builds tab. A clean block on five days of a week leaves a surprise, and each rest day takes one off that. Parts from all of it buy room things and clothes, never the big steps. Nothing you open is ever taken back.
          </p>
          <p>Food and teeth only count once you&apos;ve set them up. A low day pauses food and money. Sleep resets most of it overnight.</p>
          <Why id="room-days" />
          <Why id="blocks-a-day" />
          <Why id="good-week" />
          <StartSwitch mode={earning.mode} />
        </div>
      </Card>
    </div>
  );
}
