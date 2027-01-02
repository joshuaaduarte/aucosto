// AddButton — the one "+ New …" button for a page header (PageHeader's
// `actions`). Outlined btn-ghost look, a "+" and the label.
//   - `href`: renders a link (server-safe).
//   - otherwise a <button>; pass onClick (and aria-* attrs) from a client
//     component. PageAddButton (app/_components/page-add-button) wraps this
//     for pages whose form listens for the header button via a window event.
// No "use client": it becomes a client component only where a client file imports it.

import Link from "@/components/app-link";
import type { ButtonHTMLAttributes } from "react";

export const addButtonClass = "btn-ghost shrink-0";

function Plus() {
  return (
    <span aria-hidden className="mr-1 text-[1rem] leading-none">
      +
    </span>
  );
}

export type AddButtonProps = {
  label: string;
  href?: string;
  className?: string;
  "data-testid"?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className">;

export function AddButton({
  label,
  href,
  className = "",
  type = "button",
  "data-testid": testId,
  ...rest
}: AddButtonProps) {
  if (href) {
    return (
      <Link href={href} className={`${addButtonClass} ${className}`} data-testid={testId}>
        <Plus />
        {label}
      </Link>
    );
  }
  return (
    <button {...rest} type={type} data-testid={testId} className={`${addButtonClass} ${className}`}>
      <Plus />
      {label}
    </button>
  );
}
