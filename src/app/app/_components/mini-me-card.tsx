// Today's Mini Josh: his picture for today's mood (rendered in Blender,
// public/mini-me/), what he's up to, how he's doing, one fact and one way back. Taps through
// to his own page (/app/me). Owner only; Today never loads three.js.

import Image from "next/image";
import Link from "next/link";
import { MOOD_BACKDROP, moodPicture } from "@/lib/mini-me-look";
import type { MiniMeFull } from "@/lib/mini-me-data";
import type { ActionQuote } from "@/lib/action-quotes";
import { Quote } from "@/components/ui";
import { MiniMeFixButton } from "../me/_components/mini-me-fix-button";

// `quote`: shown once phone time has him drifting (quoteWhenDrifting).
export function MiniMeCard({ view, quote = null }: { view: MiniMeFull; quote?: ActionQuote | null }) {
  const moodLine = view.focus.building ? "Focused" : view.stageName;
  return (
    <section
      className="flex items-stretch gap-3 overflow-hidden rounded-xl border p-2.5 sm:gap-4 sm:p-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="mini-me-card"
    >
      <Link
        href="/app/me"
        className="relative block w-[7rem] shrink-0 overflow-hidden rounded-lg sm:w-[8.5rem]"
        style={{ background: MOOD_BACKDROP[view.mood], aspectRatio: "302 / 330" }}
        aria-label="Open Mini Josh"
      >
        <Image
          src={moodPicture(view.mood, view.focus.owned)}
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
            {view.routine.now.label} · {moodLine} · Level {view.level.level}
            {view.focus.parts > 0 ? ` · ⚙️ ${view.focus.parts}` : ""}
          </span>
        </Link>
        <p className="text-[0.8125rem] leading-snug" style={{ color: "var(--text-muted)" }} data-testid="mini-me-fact">
          {view.fact.replace(/ more below\.$/, " more on his page.")}
        </p>
        {view.fix ? (
          <div>
            <MiniMeFixButton fix={view.fix} variant="ghost" testId="mini-me-card-fix" />
          </div>
        ) : null}
        {quote ? <Quote quote={quote} className="mt-0.5" testId="mini-me-quote" /> : null}
      </div>
    </section>
  );
}
