// Card — the standard surface for a block of content on a tool page:
// page background, 1px --border-soft hairline, rounded-lg.
//   - padding: "md" (p-5, default — section cards), "sm" (px-4 py-3 — rows,
//     notes, small callouts), "none" (you pad the inside).
//   - tone: "plain" (default), "tint" (quiet callout), "accent" (a win /
//     celebration, accent tint).
//   - as: the element; "details" works for a collapsible card.
// Server-component safe. Extra HTML attributes (id, data-*, aria-*) pass through.

import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

export type CardProps = {
  children: ReactNode;
  as?: "div" | "section" | "article" | "aside" | "ul" | "ol" | "li" | "details";
  padding?: "none" | "sm" | "md";
  tone?: "plain" | "tint" | "accent";
  className?: string;
  style?: CSSProperties;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "className" | "style">;

const PADDING = { none: "", sm: "px-4 py-3", md: "p-5" } as const;

const TONE: Record<NonNullable<CardProps["tone"]>, CSSProperties> = {
  plain: { background: "var(--bg-page)", borderColor: "var(--border-soft)" },
  tint: { background: "var(--bg-tint)", borderColor: "var(--border-soft)" },
  accent: { background: "var(--accent-tint)", borderColor: "var(--accent-tint-strong)" },
};

export function Card({
  children,
  as: Tag = "div",
  padding = "md",
  tone = "plain",
  className = "",
  style,
  ...rest
}: CardProps) {
  return (
    <Tag
      {...rest}
      className={`rounded-lg border ${PADDING[padding]} ${className}`}
      style={{ ...TONE[tone], ...style }}
    >
      {children}
    </Tag>
  );
}
