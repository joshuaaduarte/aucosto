"use client";

// "Area" on the project page: which part of life its tasks belong to (rules in
// src/lib/task-areas.ts). Starts from what the app worked out; a tap saves
// your own answer.

import { useState, useTransition } from "react";
import { SegmentedButtons } from "@/components/ui";
import { AREA_LABEL, TASK_AREAS, type TaskArea } from "@/lib/task-areas";
import { NOT_SAVED, showToast } from "../../_components/app-toast";
import { setProjectAreaAction } from "../work-actions";

export function ProjectAreaPicker({
  projectId,
  area,
  guessed,
}: {
  projectId: string;
  /** Your answer, else the app's. */
  area: TaskArea;
  guessed: boolean;
}) {
  const [value, setValue] = useState(area);
  const [, startTransition] = useTransition();

  function pick(next: TaskArea) {
    if (next === value) return;
    const before = value;
    setValue(next);
    startTransition(async () => {
      const result = await setProjectAreaAction({ projectId, area: next }).catch(() => null);
      if (result?.ok) return;
      setValue(before);
      showToast({ message: NOT_SAVED });
    });
  }

  return (
    <div className="space-y-2" data-testid="project-area">
      <div>
        <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
          Area
        </p>
        <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          {value === "work"
            ? "Its tasks are only suggested on weekdays 8 to 5:30, unless they're due."
            : "Sorts its tasks on the Do List and decides when they're suggested."}
          {guessed && value === area ? " Worked out from its name; tap to change it." : ""}
        </p>
      </div>
      <SegmentedButtons
        aria-label="Project area"
        value={value}
        onChange={pick}
        options={TASK_AREAS.map((option) => ({ value: option, label: AREA_LABEL[option] }))}
      />
    </div>
  );
}
