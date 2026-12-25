"use client";

// Delete with a two-step confirm, like the Do List and Time: the first tap
// asks "Sure?", a second within 3 seconds deletes.

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteTaskAction } from "../actions";

export function DeleteWorkTaskButton({ id, title }: { id: string; title: string }) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [armed]);

  if (armed) {
    return (
      <form action={deleteTaskAction} className="shrink-0">
        <input type="hidden" name="id" value={id} />
        <SureButton title={title} />
      </form>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setArmed(true)}
      aria-label={`Delete ${title}`}
      className="btn-icon"
      style={{ color: "var(--text-ghost)" }}
    >
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden>
        <path d="M2 2l8 8M10 2l-8 8" />
      </svg>
    </button>
  );
}

function SureButton({ title }: { title: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={`Confirm delete ${title}`}
      className="btn-icon px-2 text-[0.6875rem] font-semibold"
      style={{ width: "auto", color: "var(--accent-strong)", background: "var(--accent-tint)" }}
    >
      {pending ? "…" : "Sure?"}
    </button>
  );
}
