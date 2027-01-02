// The choices in a task's "Area" field. Saved as the task's bucket; empty means
// the rules decide (src/lib/task-areas.ts).

import { AREA_LABEL, TASK_AREAS, isTaskArea, type TaskArea } from "@/lib/task-areas";

export function AreaOptions({ current = null, automatic }: { current?: string | null; automatic?: TaskArea }) {
  return (
    <>
      <option value="">{automatic && !current ? `Automatic (${AREA_LABEL[automatic]})` : "Automatic"}</option>
      {/* An older free-text bucket stays until it's changed. */}
      {current && !isTaskArea(current) ? <option value={current}>{current}</option> : null}
      {TASK_AREAS.map((area) => (
        <option key={area} value={area}>
          {AREA_LABEL[area]}
        </option>
      ))}
    </>
  );
}
