"use client";

// "Tomorrow planned itself": what the evening switch added, with its Undo.

import Link from "@/components/app-link";
import { useSave } from "../_components/use-save";
import { undoBuiltDaysAction } from "./actions";

export function AutoPlanned({ day }: { day: string }) {
  const { busy, save } = useSave();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/app/calendar?view=1d&day=${day}`} className="btn-ghost h-9 px-3 text-[0.8125rem]">
        See it on the calendar
      </Link>
      <button
        type="button"
        className="btn-ghost h-9 px-3 text-[0.8125rem]"
        disabled={busy}
        onClick={() => void save(() => undoBuiltDaysAction([day]), "Taken off the calendar.")}
      >
        Undo
      </button>
    </div>
  );
}
