// Today's Mini Josh: his picture for today's mood (rendered in Blender,
// public/mini-me/), what he's up to, how he's doing, one fact and one way back. Taps through
// to his own page (/app/me). Owner only; Today loads three.js only
// once you point at a link to his page (warm-mini-josh.tsx).

import Image from "next/image";
import Link from "@/components/app-link";
import { firstArt, MOOD_BACKDROP, moodPicture } from "@/lib/mini-me-look";
import type { MiniMeFull } from "@/lib/mini-me-data";
import { PARTS, hoursLabel } from "@/lib/mini-me-earning";
import type { ActionQuote } from "@/lib/action-quotes";
import { Quote } from "@/components/ui";
import { WarmMiniJosh } from "./warm-mini-josh";
import { MiniMeFixButton } from "../me/_components/mini-me-fix-button";
import { MiniMeJoinButton } from "../me/_components/mini-me-join-button";

/** One line on what he's working toward: a present waiting, or how far the next step is. */
function MiniMeNext({ earning }: { earning: MiniMeFull["earning"] }) {
  const present = earning.ready[0];
  if (present) {
    return (
      <Link href="/app/me" className="text-[0.8125rem] font-semibold hover:underline" style={{ color: "var(--accent-strong)" }} data-testid="mini-me-present">
        🎁 {present.title} is ready to open
      </Link>
    );
  }
  const next = earning.next;
  if (!next) return null;
  return (
    <Link href="/app/me" className="block space-y-1" data-testid="mini-me-next">
      <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
        {next.icon} {next.name} in {hoursLabel(next.hoursLeft)} of focus
      </span>
      <span className="block h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }}>
        <span className="block h-full rounded-full" style={{ width: `${Math.max(3, next.pct)}%`, background: "var(--accent)" }} />
      </span>
    </Link>
  );
}

// `quote`: shown once phone time has him drifting (quoteWhenDrifting).
export function MiniMeCard({ view, quote = null }: { view: MiniMeFull; quote?: ActionQuote | null }) {
  const moodLine = view.routine.alone?.level === 2 ? "Missing you" : view.focus.building ? "Focused" : view.stageName;
  return (
    <section
      className="flex items-stretch gap-3 overflow-hidden rounded-xl border p-2.5 sm:gap-4 sm:p-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="mini-me-card"
    >
      <WarmMiniJosh files={firstArt(view.routine.scene, view.face, view.routine.cycle[0]?.key === "sleeping")} />
      <Link
        href="/app/me"
        className="relative block w-[7rem] shrink-0 overflow-hidden rounded-lg sm:w-[8.5rem]"
        style={{ background: MOOD_BACKDROP[view.face], aspectRatio: "302 / 330" }}
        aria-label="Open Mini Josh"
      >
        <Image
          src={moodPicture(view.face, view.focus.owned)}
          alt={`Mini Josh: ${moodLine}`}
          fill
          sizes="(min-width: 640px) 8.5rem, 7rem"
          className="object-cover"
          // The picture's blank sky is trimmed so his face is bigger (he fills y 105-441 of 498).
          style={{ objectPosition: "50% 57%" }}
          data-testid="mini-me-picture"
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-0.5">
        <Link href="/app/me" className="group block leading-tight">
          <span className="block text-[0.9375rem] font-semibold group-hover:underline" style={{ color: "var(--text)" }}>
            Mini Josh ›
          </span>
          <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {view.routine.now.label} · {moodLine}
          </span>
        </Link>
        <MiniMeNext earning={view.earning} />
        {view.earning.comeback.ready ? (
          <p className="text-[0.75rem]" style={{ color: "var(--accent-strong)" }} data-testid="mini-me-comeback">
            Your next clean block brings him {PARTS.comeback} extra parts
          </p>
        ) : view.earning.comeback.today ? (
          <p className="text-[0.75rem]" style={{ color: "var(--accent-strong)" }} data-testid="mini-me-comeback">
            You came back today: {PARTS.comeback} extra parts for him
          </p>
        ) : null}
        <p className="text-[0.8125rem] leading-snug" style={{ color: "var(--text-muted)" }} data-testid="mini-me-fact">
          {view.routine.alone?.line ?? view.fact.replace(/ more below\.$/, " more on his page.")}
        </p>
        {view.routine.join && view.routine.alone ? (
          <div>
            <MiniMeJoinButton join={view.routine.join} />
          </div>
        ) : view.fix ? (
          <div>
            <MiniMeFixButton fix={view.fix} variant="ghost" testId="mini-me-card-fix" />
          </div>
        ) : null}
        {quote ? <Quote quote={quote} className="mt-0.5" testId="mini-me-quote" /> : null}
      </div>
    </section>
  );
}
