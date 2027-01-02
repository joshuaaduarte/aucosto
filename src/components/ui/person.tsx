// PersonAvatar + PersonChip — the one look for a Rolodex person (or a
// household member) wherever they're named.
//
// PersonAvatar: the initial circle. One size scale (sm 1.25rem, md 2rem,
// lg 2.75rem), one background rule: a soft tint of categoryColor(name), so a
// person keeps the same colour everywhere, with the first letter in --text.
// Decorative by default (aria-hidden): the name is always written beside it;
// pass `label` when it stands alone (it then gets role="img").
//
// PersonChip: PersonAvatar(sm) + name, for rows and meta lines. `id` links to
// /app/rolodex/<id> (linked={false} inside another link or button; href
// overrides). Rows that are a whole person (the Rolodex list, work people)
// use PersonAvatar size="md" + the name in their own layout.
// Server-component safe.

import Link from "@/components/app-link";
import type { CSSProperties, ReactNode } from "react";
import { categoryColor } from "@/lib/time-categories";
import { personInitial } from "@/lib/home";

const AVATAR_SIZE = {
  sm: "h-5 w-5 text-[0.625rem]",
  md: "h-8 w-8 text-[0.8125rem]",
  lg: "h-11 w-11 text-[1.125rem]",
} as const;

export function personAvatarStyle(name: string): CSSProperties {
  return {
    background: `color-mix(in srgb, ${categoryColor(name)} 26%, var(--bg-page))`,
    color: "var(--text)",
  };
}

export type PersonAvatarProps = {
  name: string;
  size?: keyof typeof AVATAR_SIZE;
  /** Accessible name when the avatar stands alone (no name written beside it). */
  label?: string;
  /** Hover text, e.g. "Added by Ana". */
  title?: string;
  /** Replaces the initial (e.g. an emoji for a pet or a "·" for "anyone"). */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

export function PersonAvatar({ name, size = "md", label, title, children, className = "", style }: PersonAvatarProps) {
  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none ${AVATAR_SIZE[size]} ${className}`}
      style={{ ...personAvatarStyle(name), ...style }}
      title={title}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-person-avatar=""
    >
      {children ?? personInitial(name)}
    </span>
  );
}

export function personHref(id: string): string {
  return `/app/rolodex/${id}`;
}

export type PersonChipProps = {
  name: string;
  id?: string | null;
  href?: string;
  linked?: boolean;
  size?: "sm" | "md";
  className?: string;
  style?: CSSProperties;
  title?: string;
};

export function PersonChip({ name, id, href, linked = true, size = "sm", className = "", style, title }: PersonChipProps) {
  const target = linked ? (href ?? (id ? personHref(id) : null)) : null;
  const classes = `inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle ${
    size === "md" ? "text-[0.8125rem]" : "text-[0.75rem]"
  } ${target ? "transition-colors hover:text-text" : ""} ${className}`;
  const styles: CSSProperties = { color: "var(--text-muted)", ...style };
  const inner = (
    <>
      <PersonAvatar name={name} size="sm" />
      <span className="truncate">{name}</span>
    </>
  );
  if (target) {
    return (
      <Link href={target} className={classes} style={styles} title={title} data-person-chip="">
        {inner}
      </Link>
    );
  }
  return (
    <span className={classes} style={styles} title={title} data-person-chip="">
      {inner}
    </span>
  );
}
