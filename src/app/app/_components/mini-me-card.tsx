// Today's Mini Josh: his room at card size, how he's doing, one fact and one
// way back. Taps through to his own page (/app/me). Owner only; drawn as
// plain SVG here so Today never loads three.js.

import Link from "next/link";
import type { MiniMeView } from "@/lib/mini-me";
import { MiniJoshRoom } from "../me/_components/mini-josh-room";
import { MiniMeFixButton } from "../me/_components/mini-me-fix-button";

export function MiniMeCard({ view }: { view: MiniMeView }) {
  return (
    <section
      className="flex items-stretch gap-3 overflow-hidden rounded-xl border p-2.5 sm:gap-4 sm:p-3"
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="mini-me-card"
    >
      <Link
        href="/app/me"
        className="block w-[7.5rem] shrink-0 overflow-hidden rounded-lg sm:w-[9.5rem]"
        aria-label="Open Mini Josh"
      >
        <MiniJoshRoom
          stage={view.stage}
          slips={view.slips}
          unlocks={view.unlocks}
          className="block h-full w-full"
          title={`Mini Josh: ${view.stageName}`}
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-0.5">
        <Link href="/app/me" className="group block leading-tight">
          <span className="block text-[0.9375rem] font-semibold group-hover:underline" style={{ color: "var(--text)" }}>
            Mini Josh ›
          </span>
          <span className="block text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {view.stageName} · Level {view.level.level}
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
      </div>
    </section>
  );
}
