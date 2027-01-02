// TaskCheck, TaskRow, TaskMeta, DueChip — the one look for a task (a Do List
// item, a project task, a picked task) wherever it shows up. The Do List card
// (src/app/app/do/do-item-card.tsx) is the reference and renders through these.
//
// TaskCheck: the round check (the `.list-check` circle in globals.css, filled
// --text with a check mark when done; ≥2.5rem hit area under pointer:coarse).
//   as="button" (default): a real control; every button prop passes through
//     (type="submit" inside a server form, where it flips while the save is
//     on its way; onClick in a client component).
//   as="span": decorative, when the parent (a <label>, a link, a button) is
//     the control.
//
// TaskRow: the line layout. check slot · title (done = line-through +
// --text-faint) with a meta slot under it · trailing slot (timer button, menu).
//   - onTitleClick makes the title area a button (open details, edit);
//     titleHref makes it a link. Neither: plain text.
//   - body replaces the title + meta area (e.g. an inline rename field).
//   - size: "md" (Do List, 0.9375rem) or "sm" (compact lists, 0.875rem).
//   - Titles wrap by default so the whole task name is always readable (a
//     long unbroken string like a URL breaks anywhere instead of overflowing).
//     The check and trailing slots sit on the title's first line, not centred
//     against a multi-line title. clampTitle opts a compact list into one line
//     (true) or N lines (a number) with an ellipsis; the Do List and project
//     task lists never clamp.
//   - Padding comes from className so it fits a bordered card or a bare list.
//   Inside a title button or link, meta must be inline (spans, ProjectChip
//   with linked={false}).
//
// TaskMeta: the quiet 0.75rem line under a title (project, estimate, …).
//   It wraps to a second line rather than cutting anything off; a project
//   chip still truncates past 14rem.
//
// DueChip: the one look for a task date: "due Wed", "overdue 2 days", a start
// day, a repeat ("every Sat"), or a free label ("for today"). Labels come from
// src/lib/do-dates.ts; overdue (or tone="attention") uses --attention.
//
// Server-component safe (no hooks); handlers are passed by client parents.

import Link from "@/components/app-link";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { dayLabel, dueLabel, repeatLabel } from "@/lib/do-dates";
import { TaskCheckSubmit } from "./task-check-submit";

// ---------------------------------------------------------------------------
// TaskCheck
// ---------------------------------------------------------------------------

export type TaskCheckProps = {
  checked?: boolean;
  as?: "button" | "span";
} & ButtonHTMLAttributes<HTMLButtonElement>;

export function TaskCheck({ checked = false, as = "button", className = "", type = "button", ...rest }: TaskCheckProps) {
  const classes = `list-check shrink-0 ${className}`;
  if (as === "span") {
    return <span className={classes} data-checked={checked ? "" : undefined} aria-hidden style={rest.style} />;
  }
  if (type === "submit") return <TaskCheckSubmit checked={checked} className={classes} {...rest} />;
  return <button type={type} className={classes} data-checked={checked ? "" : undefined} {...rest} />;
}

// ---------------------------------------------------------------------------
// TaskRow + TaskMeta
// ---------------------------------------------------------------------------

export type TaskRowProps = {
  check?: ReactNode;
  title: ReactNode;
  done?: boolean;
  meta?: ReactNode;
  trailing?: ReactNode;
  onTitleClick?: () => void;
  /** aria-expanded on the title button (when it opens details). */
  titleExpanded?: boolean;
  /** aria-label / title on the title button or link. */
  titleLabel?: string;
  titleHref?: string;
  body?: ReactNode;
  size?: "md" | "sm";
  /** Cut the title to one line (true) or N lines with an ellipsis. Off by default: titles wrap. */
  clampTitle?: number | boolean;
  as?: "div" | "li";
  className?: string;
  style?: CSSProperties;
};

export function TaskRow({
  check,
  title,
  done = false,
  meta,
  trailing,
  onTitleClick,
  titleExpanded,
  titleLabel,
  titleHref,
  body,
  size = "md",
  clampTitle = false,
  as: Tag = "div",
  className = "",
  style,
}: TaskRowProps) {
  const lines = clampTitle === true ? 1 : typeof clampTitle === "number" && clampTitle > 0 ? Math.floor(clampTitle) : 0;
  const titleText = (
    <span
      className={`block ${lines === 1 ? "truncate" : "whitespace-normal break-words [overflow-wrap:anywhere]"} ${
        size === "md" ? "text-[0.9375rem]" : "text-[0.875rem]"
      }`}
      title={lines && typeof title === "string" ? title : undefined}
      style={{
        lineHeight: "var(--task-line)",
        color: done ? "var(--text-faint)" : "var(--text)",
        textDecoration: done ? "line-through" : undefined,
        ...(lines > 1
          ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }
          : null),
      }}
    >
      {title}
    </span>
  );
  const area = "min-w-0 flex-1 text-left";
  const slot = "flex h-[var(--task-line)] shrink-0 items-center empty:hidden";
  let main: ReactNode;
  if (body) {
    main = <div className={area}>{body}</div>;
  } else if (onTitleClick) {
    main = (
      <button type="button" className={area} onClick={onTitleClick} aria-expanded={titleExpanded} aria-label={titleLabel}>
        {titleText}
        {meta}
      </button>
    );
  } else if (titleHref) {
    main = (
      <Link href={titleHref} className={area} aria-label={titleLabel}>
        {titleText}
        {meta}
      </Link>
    );
  } else {
    main = (
      <span className={`block ${area}`}>
        {titleText}
        {meta}
      </span>
    );
  }
  return (
    <Tag
      className={`flex items-start gap-2.5 ${className}`}
      style={{ ["--task-line" as string]: size === "md" ? "1.375rem" : "1.25rem", ...style }}
      data-task-row=""
    >
      {/* Slots are one title line tall and centre their controls on it, so a
          wrapped title grows downward while the check and buttons stay put. */}
      {check ? <div className={slot}>{check}</div> : null}
      {main}
      {trailing ? <div className={`${slot} gap-2.5`}>{trailing}</div> : null}
    </Tag>
  );
}

export function TaskMeta({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.75rem] leading-[1.125rem] [&_[data-project-chip]]:max-w-[14rem] ${className}`}
      style={{ color: "var(--text-faint)" }}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// DueChip
// ---------------------------------------------------------------------------

export type DueChipProps = {
  /** Deadline day key → "due Fri" / "overdue 2 days" (needs todayKey). */
  dueOn?: string | null;
  /** Start day key → "Mon" / "Dec 22" (needs todayKey). */
  startOn?: string | null;
  /** Repeat rule → "every Sat". */
  repeat?: string | null;
  /** A ready-made label ("for today", "since Mon"); wins over the others. */
  label?: string | null;
  /** Today's local day key, from the server, so labels read the same on both sides. */
  todayKey?: string;
  tone?: "default" | "attention";
  className?: string;
  "data-testid"?: string;
};

export function dueChipLabel({ dueOn, startOn, repeat, label, todayKey }: DueChipProps): string | null {
  if (label) return label;
  if (dueOn && todayKey) return dueLabel(dueOn, todayKey);
  if (startOn && todayKey) return dayLabel(startOn, todayKey);
  if (repeat) return repeatLabel(repeat);
  return null;
}

export function DueChip(props: DueChipProps) {
  const text = dueChipLabel(props);
  if (!text) return null;
  const attention = props.tone === "attention" || (!props.label && Boolean(props.dueOn) && text.startsWith("overdue"));
  return (
    <span
      className={`inline-flex min-w-0 max-w-[14rem] shrink-0 items-center rounded-full border px-1.5 py-px text-[0.6875rem] leading-4 ${props.className ?? ""}`}
      title={text}
      data-testid={props["data-testid"]}
      style={{
        borderColor: attention ? "var(--attention)" : "var(--border-faint)",
        color: attention ? "var(--attention)" : "var(--text-muted)",
      }}
    >
      <span className="truncate">{text}</span>
    </span>
  );
}
