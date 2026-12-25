"use client";

// "Join him": starts the timer for the block he's on without you, tied to
// that block. Used on his page and on Today's card.

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { showToast } from "@/app/app/_components/app-toast";
import type { Routine } from "@/lib/mini-me-routine";
import { joinMiniMeAction } from "../actions";

export function MiniMeJoinButton({ join, variant = "ghost" }: { join: NonNullable<Routine["join"]>; variant?: "ink" | "ghost" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={`${variant === "ink" ? "btn-ink" : "btn-ghost"} shrink-0 text-[0.8125rem]`}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await joinMiniMeAction(join);
          showToast({ message: result.ok ? (result.note ?? "Started.") : result.error });
          if (result.ok) router.refresh();
        })
      }
      data-testid="mini-join"
    >
      {pending ? "Starting…" : "Join him"}
    </button>
  );
}
