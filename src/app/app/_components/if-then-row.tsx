"use client";

// The For you row's body when one of your if-then plans comes up: your own
// sentence, and whether you did it (src/lib/if-then.ts).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { answerIfThen } from "../goals/actions";
import { NOT_SAVED, showToast } from "./app-toast";

export function IfThenRow({ goalId, day, when, then }: { goalId: string; day: string; when: string; then: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const answer = async (did: boolean) => {
    setBusy(true);
    try {
      const result = await answerIfThen({ goalId, day, did });
      if (!result.ok) {
        showToast({ message: result.error });
        return;
      }
      showToast({
        message: did ? "Done, just like you planned" : "Put away for today",
        onUndo: () => answerIfThen({ goalId, day, did, undone: true }),
      });
      router.refresh();
    } catch {
      showToast({ message: NOT_SAVED });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2.5">
      <p className="text-[0.875rem] [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
        You wrote: if {when}, I&apos;ll {then}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="btn-ink" disabled={busy} onClick={() => void answer(true)}>
          Did it
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void answer(false)}>
          Not today
        </button>
      </div>
    </div>
  );
}
