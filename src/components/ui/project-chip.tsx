// ProjectChip — the one look for a project named beside something else (a
// task, a time entry, a calendar block, a deadline, a review row): a small
// coloured dot + the name, quiet --text-muted text, no filled background,
// truncates with an ellipsis.
//   - color: the project's own colour (e.g. its area colour) when the data
//     carries one, else categoryColor(name), the app's single colour system.
//   - id: links to /app/projects/<id>. Pass linked={false} when the chip sits
//     inside another link or button (a link can't nest in those). href
//     overrides the target.
//   - size: "sm" (0.75rem, meta lines, default) or "md" (0.8125rem).
// Server-component safe.

import Link from "@/components/app-link";
import type { CSSProperties } from "react";
import { categoryColor } from "@/lib/time-categories";

export type ProjectChipProps = {
  name: string;
  id?: string | null;
  href?: string;
  linked?: boolean;
  color?: string | null;
  size?: "sm" | "md";
  className?: string;
  style?: CSSProperties;
  title?: string;
};

export function projectHref(id: string): string {
  return `/app/projects/${id}`;
}

export function ProjectChip({
  name,
  id,
  href,
  linked = true,
  color,
  size = "sm",
  className = "",
  style,
  title,
}: ProjectChipProps) {
  const target = linked ? (href ?? (id ? projectHref(id) : null)) : null;
  const classes = `inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle ${
    size === "md" ? "text-[0.8125rem]" : "text-[0.75rem]"
  } ${target ? "transition-colors hover:text-text" : ""} ${className}`;
  const inner = (
    <>
      <span
        className={`shrink-0 rounded-full ${size === "md" ? "h-2 w-2" : "h-1.5 w-1.5"}`}
        style={{ background: color || categoryColor(name) }}
        aria-hidden
      />
      <span className="truncate">{name}</span>
    </>
  );
  const styles: CSSProperties = { color: "var(--text-muted)", ...style };
  if (target) {
    return (
      <Link href={target} className={classes} style={styles} title={title ?? name} data-project-chip="">
        {inner}
      </Link>
    );
  }
  return (
    <span className={classes} style={styles} title={title ?? name} data-project-chip="">
      {inner}
    </span>
  );
}
