"use client";

import Link from "@/components/app-link";
import { momentumDotColor } from "@/lib/projects";
import type { NextStepView } from "@/lib/project-steps";
import { NextStepControl } from "./next-step";
import type { ProjectCardView } from "./project-card";

/** A project in Now on the Projects page: how it's going in words, and its next step to act on. */
export function NowProjectCard({
  view,
  step,
  highlighted,
  onQuickAction,
}: {
  view: ProjectCardView;
  step: NextStepView;
  highlighted: boolean;
  onQuickAction: (view: ProjectCardView) => void;
}) {
  return (
    <article
      className="card-in relative flex flex-col overflow-hidden rounded-2xl"
      style={{
        background: "var(--bg-page)",
        boxShadow: highlighted ? `0 0 0 2px ${view.stripColor}` : "var(--shadow-card)",
      }}
    >
      <span aria-hidden className="h-1.5 w-full shrink-0" style={{ background: view.stripColor }} />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-[1rem] font-semibold leading-snug tracking-tight">
              <Link href={`/app/projects/${view.id}`} className="hover:underline" style={{ color: "var(--text)" }}>
                {view.name}
              </Link>
            </h3>
            <p
              className="mt-0.5 flex items-baseline gap-1.5 text-[0.75rem]"
              style={{ color: "var(--text-muted)" }}
            >
              <span
                aria-hidden
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: momentumDotColor(view.momentum) }}
              />
              <span className="min-w-0">{view.statusLine}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label={`More actions for ${view.name}`}
            onClick={() => onQuickAction(view)}
            className="btn-icon h-8 w-8 shrink-0 rounded-full"
            style={{ color: "var(--text-faint)" }}
          >
            ⋯
          </button>
        </div>
        <NextStepControl key={view.id} view={step} />
      </div>
    </article>
  );
}
