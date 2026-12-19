// SectionLabel — the small uppercase label above a group ("Morning · 3",
// "Done today"). Use it instead of hand-writing
// `text-[0.6875rem] font-semibold uppercase tracking-wider` + --text-faint.
//   - `count` appends " · n".
//   - `action` (a small link/button) sits on the right; `className` then goes
//     on the row wrapper.
// For a <details> summary, put the label's look on the <summary> with
// `sectionLabelClass` (exported below). Server-component safe.

import type { ReactNode } from "react";

export const sectionLabelClass = "text-[0.6875rem] font-semibold uppercase tracking-wider";
export const sectionLabelStyle = { color: "var(--text-faint)" } as const;

export type SectionLabelProps = {
  children: ReactNode;
  as?: "p" | "h2" | "h3" | "span";
  count?: number;
  action?: ReactNode;
  className?: string;
  id?: string;
};

export function SectionLabel({ children, as: Tag = "p", count, action, className = "", id }: SectionLabelProps) {
  const label = (
    <Tag
      id={id}
      className={`${sectionLabelClass} ${action ? "" : className}`}
      style={sectionLabelStyle}
    >
      {children}
      {count !== undefined ? ` · ${count}` : ""}
    </Tag>
  );
  if (!action) return label;
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      {label}
      <div className="shrink-0">{action}</div>
    </div>
  );
}
