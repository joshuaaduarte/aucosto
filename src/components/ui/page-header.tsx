// PageHeader — the one header every tool page opens with.
//
// Use it at the top of each page under src/app/app/<tool>/page.tsx instead of
// hand-writing an <h1>. Rules that keep pages consistent:
//   - `title` is the page's menu name ("Do List", "Habits") — never a live
//     number; numbers go in `subtitle`.
//   - `eyebrow` is ONLY for information the title doesn't carry (a date, a
//     parent name). Never repeat the title there.
//   - `subtitle` is the one live fact line ("1 of 4 today · best streak 1").
//   - `actions` holds the page's AddButton plus at most one or two quiet links.
//   - Sub-pages pass `backHref` (and `backLabel`, default "Back").
//   - `leading` sits left of the title (a person page's PersonAvatar size="lg").
//   - On a phone the top bar already says the page's name, so a top-level page
//     (no `backHref`) keeps its title for screen readers only and its live
//     line and actions share one row. Every page without a `backHref` must
//     therefore be named by `navSection` (nav-model.tsx).
// Server-component safe.

import Link from "@/components/app-link";
import type { ReactNode } from "react";

export type PageHeaderProps = {
  title: string;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
  leading?: ReactNode;
  className?: string;
};

export function PageHeader({
  title,
  eyebrow,
  subtitle,
  actions,
  backHref,
  backLabel = "Back",
  leading,
  className = "",
}: PageHeaderProps) {
  const named = !backHref && !leading;
  const bare = named && !eyebrow && !subtitle && !actions;
  return (
    <header
      data-page-header
      // flex-wrap: the actions sit beside the title when they fit (also on a
      // phone) and drop below it when they don't.
      className={`${bare ? "max-lg:sr-only " : ""}fade-in flex flex-wrap items-center justify-between gap-x-4 gap-y-3 lg:items-end ${className}`}
    >
      <div className={`min-w-[min(100%,12rem)] flex-1 ${named && !eyebrow && !subtitle ? "max-lg:sr-only" : ""}`}>
        {backHref ? (
          <Link
            href={backHref}
            className="mb-1.5 inline-flex items-center gap-1 text-[0.8125rem] font-medium hover:underline [@media(pointer:coarse)]:min-h-[2.5rem]"
            style={{ color: "var(--text-muted)" }}
          >
            <span aria-hidden>←</span>
            {backLabel}
          </Link>
        ) : null}
        {eyebrow ? (
          <p
            className="text-[0.75rem] font-medium uppercase tracking-wider"
            style={{ color: "var(--text-faint)" }}
          >
            {eyebrow}
          </p>
        ) : null}
        {leading ? (
          <div className={`${eyebrow ? "mt-1 " : ""}flex items-center gap-3`}>
            {leading}
            <h1
              className="min-w-0 text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
              style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
            >
              {title}
            </h1>
          </div>
        ) : (
          <h1
            className={`${named ? "max-lg:sr-only " : ""}${eyebrow ? "mt-1 " : ""}text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]`}
            style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
          >
            {title}
          </h1>
        )}
        {subtitle ? (
          <p className={`${named && !eyebrow ? "lg:mt-1" : "mt-1"} text-[0.8125rem]`} style={{ color: "var(--text-muted)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
