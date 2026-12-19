// EmptyState — what a page or section shows when there's nothing in it yet.
// A quiet centred block on the Card surface: optional icon/glyph, a title,
// an optional body line and an optional action (an AddButton or link).
// Server-component safe.

import type { ReactNode } from "react";

export type EmptyStateProps = {
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  /** A glyph or emoji above the title, e.g. "✓". */
  icon?: ReactNode;
  className?: string;
};

export function EmptyState({ title, body, action, icon, className = "" }: EmptyStateProps) {
  return (
    <section
      className={`rounded-lg border px-5 py-8 text-center ${className}`}
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
    >
      {icon ? (
        <p className="text-[1.5rem]" aria-hidden>
          {icon}
        </p>
      ) : null}
      <p className={`${icon ? "mt-1 " : ""}text-[0.9375rem] font-semibold`} style={{ color: "var(--text)" }}>
        {title}
      </p>
      {body ? (
        <p className="mx-auto mt-1 max-w-sm text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {body}
        </p>
      ) : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </section>
  );
}
