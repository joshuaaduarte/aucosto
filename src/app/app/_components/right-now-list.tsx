"use client";

// "Right now": the tasks that fit this moment, each with its area and the
// reason. Tick one (Undo in the toast), start a timer on it, or open it.
// Used on the Do List and on Today. Rules: src/lib/task-moment.ts.

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TaskCheck, TaskMeta, TaskRow } from "@/components/ui";
import { AREA_LABEL, type TaskArea } from "@/lib/task-areas";
import { categoryColor } from "@/lib/time-categories";
import { completeDoItemAction, startDoItemTimerAction, undoCompleteDoItemAction } from "../do/actions";
import { NOT_SAVED, showToast } from "./app-toast";
import { StartTimerButton } from "./start-timer-button";

export type RightNowRow = {
  id: string;
  title: string;
  area: TaskArea;
  why: string;
  status: string;
  actualMinutes: number | null;
};

/** An area's dot and name, for a task's meta line. */
export function AreaTag({ area }: { area: TaskArea }) {
  return (
    <>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: categoryColor(area) }} aria-hidden />
      <span className="shrink-0">{AREA_LABEL[area]}</span>
    </>
  );
}

export function RightNowList({
  rows,
  line,
  waiting,
  why,
}: {
  rows: RightNowRow[];
  /** What the picks were based on. */
  line: string;
  waiting: string | null;
  why?: ReactNode;
}) {
  const router = useRouter();
  const [finishing, setFinishing] = useState<string | null>(null);

  async function finish(row: RightNowRow) {
    setFinishing(row.id);
    try {
      const formData = new FormData();
      formData.set("id", row.id);
      if (row.actualMinutes) formData.set("actualMinutes", String(row.actualMinutes));
      await completeDoItemAction(formData);
      showToast({
        message: `Done: ${row.title}`,
        onUndo: () => undoCompleteDoItemAction({ id: row.id, status: row.status, actualMinutes: row.actualMinutes }),
      });
      router.refresh();
    } catch {
      showToast({ message: NOT_SAVED });
    } finally {
      setFinishing(null);
    }
  }

  return (
    <div data-testid="right-now">
      {line ? (
        <p className="text-[0.8125rem] [overflow-wrap:anywhere]" style={{ color: "var(--text-muted)" }}>
          {line}
        </p>
      ) : null}
      <ol className="divide-y" style={{ borderColor: "var(--border-faint)" }}>
        {rows.map((row) => (
          <li key={row.id}>
            <TaskRow
              className="py-2.5"
              done={finishing === row.id}
              check={
                <TaskCheck
                  checked={finishing === row.id}
                  disabled={finishing !== null}
                  onClick={() => finish(row)}
                  aria-label={`Mark ${row.title} done`}
                  title="Mark done"
                />
              }
              title={row.title}
              titleHref={`/app/do?task=${row.id}`}
              meta={
                <TaskMeta>
                  <span className="min-w-0 break-words">
                    <span
                      className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle"
                      style={{ background: categoryColor(row.area) }}
                      aria-hidden
                    />
                    {AREA_LABEL[row.area]} · {row.why}
                  </span>
                </TaskMeta>
              }
              trailing={
                <StartTimerButton id={row.id} action={startDoItemTimerAction} compact label={`Start a timer for ${row.title}`} />
              }
            />
          </li>
        ))}
      </ol>
      {waiting || why ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {waiting ? <span>{waiting}</span> : null}
          {why}
        </div>
      ) : null}
    </div>
  );
}
