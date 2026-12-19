// Mini Josh's own page: his room in 3D with him in it (models made in
// Blender, public/mini-me/), what is helping and hurting him today, the
// focus project and parts shop, his level and what it unlocks.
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
import { requireViewerContext } from "@/lib/viewer-context";
import { LowDaySwitch } from "../_components/low-day-card";
import { FocusProject } from "./_components/focus-project";
import { MiniJoshLive } from "./_components/mini-josh-live";
import { MiniMeFixButton } from "./_components/mini-me-fix-button";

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

  const view = await loadMiniMe({
    userId: context.effectiveUserId,
    financeUserId: context.financeUserId ?? context.effectiveUserId,
    financeVisible: context.financeVisible,
  });

  if (!view) {
    return (
      <div className="space-y-4">
        <h1 className="text-[1.5rem] font-bold tracking-tight">Mini Josh</h1>
        <p style={{ color: "var(--text-muted)" }}>He couldn&apos;t load just now. Try again in a minute.</p>
      </div>
    );
  }

  const { level, focus } = view;
  const pieces = roomPieces({
    stage: view.stage,
    slips: view.slips,
    unlocks: view.unlocks,
    building: focus.building,
    owned: focus.owned,
  });
  const pct = level.span > 0 ? Math.round((level.into / level.span) * 100) : 100;

  return (
    <div className="mx-auto max-w-3xl space-y-6" data-testid="mini-me-page">
      <header>
        <p className="text-[0.75rem] font-medium uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          Level {level.level} · {focus.building ? "Focused" : view.stageName}
        </p>
        <h1 className="mt-1 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]">Mini Josh</h1>
      </header>

      <div
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border sm:aspect-[16/10]"
        style={{ borderColor: "var(--border-soft)", background: MOOD_BACKDROP[view.mood] }}
        data-testid="mini-me-room"
      >
        <MiniJoshLive
          mood={view.mood}
          stage={view.stage}
          building={focus.building}
          pieces={pieces}
          picture={moodPicture(view.mood, focus.owned)}
          label={`Mini Josh in his room: ${focus.building ? "building a drone" : view.stageName}`}
        />
      </div>

      <section className="space-y-3">
        <p className="text-[1rem] leading-snug" style={{ color: "var(--text)" }} data-testid="mini-me-page-fact">
          {view.fact}
        </p>
        {view.fix ? <MiniMeFixButton fix={view.fix} testId="mini-me-page-fix" /> : null}
      </section>

      <FocusProject focus={focus} />

      <section className="space-y-1.5" aria-label="Level">
        <div className="flex items-baseline justify-between text-[0.8125rem]">
          <span className="font-semibold" style={{ color: "var(--text)" }}>
            Level {level.level}
          </span>
          <span style={{ color: "var(--text-faint)" }}>
            {level.toNext} points to level {level.level + 1}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--accent)" }} />
        </div>
        <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Points come from things done: a timer finished, a habit, a task, a meal logged, money caught up. Levels never go down.
        </p>
      </section>

      <section className="rounded-xl border px-4" style={{ borderColor: "var(--border-soft)" }}>
        <h2 className="pt-3 text-[0.8125rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          What helps and hurts him today
        </h2>
        <ul className="divide-y" style={{ borderColor: "var(--border-soft)" }}>
          {view.vitals.map((vital) => (
            <VitalRow key={vital.key} vital={vital} />
          ))}
        </ul>
      </section>

      {view.lowDay ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Low day is on: food and money wait until tomorrow. <Link href="/app" className="underline">Back to Today</Link>
        </p>
      ) : (
        <LowDaySwitch />
      )}

      <section className="space-y-3">
        <h2 className="text-[0.8125rem] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
          His room grows with you
        </h2>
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

      <details className="rounded-xl border px-4 py-3 text-[0.8125rem]" style={{ borderColor: "var(--border-soft)", color: "var(--text-muted)" }}>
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
            While a focus timer runs he builds a drone at his bench. 25 minutes off your watched apps finishes one and earns 5 parts; a timer that ends sooner still earns 1 part per 5 minutes. Parts buy things for his room and outfits.
          </p>
          <p>Food and teeth only count once you&apos;ve set them up. A low day pauses food and money. Sleep resets most of it overnight.</p>
        </div>
      </details>
    </div>
  );
}
