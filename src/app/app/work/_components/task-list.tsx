import Link from "@/components/app-link";
import { dueLabel, taskKindLabel, type WorkTaskSummary } from "@/lib/work";
import { toggleTaskDoneAction, updateTaskAction } from "../actions";
import { DeleteWorkTaskButton } from "./delete-task-button";
import { WorkForm } from "./work-form";
import { DueChip, TaskCheck, TaskMeta, TaskRow } from "@/components/ui";
import { Disclosure, FieldLabel, LinkRefs, LinkSelects, Meta, type WorkNameMaps } from "./ui";

export function TaskList({
  tasks,
  workspaceId,
  maps,
  today,
  emptyText = "No tasks.",
}: {
  tasks: WorkTaskSummary[];
  workspaceId: string;
  maps: WorkNameMaps;
  today: Date;
  emptyText?: string;
}) {
  if (tasks.length === 0) {
    return (
      <p className="px-3 py-2.5 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
        {emptyText}
      </p>
    );
  }
  return (
    <ul>
      {tasks.map((task, i) => (
        <WorkTaskRow
          key={task.id}
          task={task}
          workspaceId={workspaceId}
          maps={maps}
          today={today}
          last={i === tasks.length - 1}
        />
      ))}
    </ul>
  );
}

function WorkTaskRow({
  task,
  workspaceId,
  maps,
  today,
  last,
}: {
  task: WorkTaskSummary;
  workspaceId: string;
  maps: WorkNameMaps;
  today: Date;
  last: boolean;
}) {
  const done = task.status === "done";
  const due = dueLabel(task.dueDate, today);
  const overdue = !done && task.dueDate ? new Date(task.dueDate) < new Date(today.getFullYear(), today.getMonth(), today.getDate()) : false;

  return (
    <li className="px-3 py-2" style={last ? undefined : { borderBottom: "1px solid var(--border-faint)" }}>
      <TaskRow
        size="sm"
        className="items-start"
        done={done}
        check={
          <form action={toggleTaskDoneAction} className="shrink-0">
            <input type="hidden" name="id" value={task.id} />
            <input type="hidden" name="done" value={done ? "false" : "true"} />
            <TaskCheck type="submit" checked={done} aria-label={done ? "Reopen task" : "Complete task"} />
          </form>
        }
        title={
          <>
            {task.isImportant && !done && (
              <span title="Important" style={{ color: "var(--accent)" }}>
                ★{" "}
              </span>
            )}
            {task.title}
          </>
        }
        meta={
          <TaskMeta className="flex-wrap gap-y-0.5">
            {due && <DueChip label={due} tone={overdue ? "attention" : "default"} />}
            {task.kind !== "task" && <Meta>{taskKindLabel(task.kind)}</Meta>}
            {task.status === "waiting" && <Meta>Waiting{task.waitingOn ? ` on ${task.waitingOn}` : ""}</Meta>}
            <LinkRefs refs={task} maps={maps} />
            {task.doItemId && !done && (
              <Link
                href="/app/do"
                className="text-[0.6875rem] hover:underline"
                style={{ color: "var(--text-ghost)" }}
                title="This task lives on the Do List"
              >
                · in Do
              </Link>
            )}
          </TaskMeta>
        }
        trailing={
          <DeleteWorkTaskButton id={task.id} title={task.title} />
        }
      />
      {!done && (
        <div className="mt-0.5 pl-[1.875rem]">
          <Disclosure summary="Edit">
            <WorkForm action={updateTaskAction} submitLabel="Save task">
              <input type="hidden" name="id" value={task.id} />
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <div className="space-y-2">
                <input
                  name="title"
                  defaultValue={task.title}
                  required
                  maxLength={300}
                  className="field"
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="block">
                    <FieldLabel>Due</FieldLabel>
                    <input
                      type="date"
                      name="dueDate"
                      defaultValue={task.dueDate ? task.dueDate.slice(0, 10) : ""}
                      className="field"
                    />
                  </label>
                  <label className="block">
                    <FieldLabel>Kind</FieldLabel>
                    <select name="kind" defaultValue={task.kind} className="field">
                      <option value="task">Task</option>
                      <option value="prep">Prep</option>
                      <option value="followup">Follow-up</option>
                    </select>
                  </label>
                  <label className="block">
                    <FieldLabel>Waiting on</FieldLabel>
                    <input
                      name="waitingOn"
                      defaultValue={task.waitingOn ?? ""}
                      maxLength={200}
                      placeholder="Who / what"
                      className="field"
                    />
                  </label>
                  <label className="flex items-end gap-1.5 pb-2.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                    <input
                      type="checkbox"
                      name="isImportant"
                      defaultChecked={task.isImportant}
                    />
                    Important
                  </label>
                </div>
                <LinkSelects maps={maps} defaults={task} />
              </div>
            </WorkForm>
          </Disclosure>
        </div>
      )}
    </li>
  );
}
