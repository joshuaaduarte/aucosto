"use client";

import Link from "@/components/app-link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  createTaskAction,
  renameTaskAction,
  setTaskTodayAction,
  toggleTaskAction,
} from "../actions";
import type { ProjectTaskRecord } from "@/lib/services/projects";
import { SectionLabel, TaskCheck, TaskRow } from "@/components/ui";

export function TaskList({
  projectId,
  tasks,
}: {
  projectId: string;
  tasks: ProjectTaskRecord[];
}) {
  const today = tasks.filter((task) => task.isToday && !task.done);
  const backlog = tasks.filter((task) => !task.isToday && !task.done);
  const done = tasks.filter((task) => task.done);

  return (
    <div className="space-y-5">
      <Section
        title="Today"
        hint="Pulled into today's focus"
        projectId={projectId}
        tasks={today}
        emptyLabel="Nothing pulled into today yet."
        addAsToday
      />
      <Section
        title="Backlog"
        hint="Everything else"
        projectId={projectId}
        tasks={backlog}
        emptyLabel="Backlog is clear."
        addAsToday={false}
      />
      {done.length > 0 ? (
        <details>
          <summary
            className="cursor-pointer list-none text-[0.75rem] font-medium"
            style={{ color: "var(--text-faint)" }}
          >
            {done.length} completed
          </summary>
          <ol className="mt-2 space-y-1">
            {done.map((task) => (
              <ProjectTaskRow key={task.id} projectId={projectId} task={task} />
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}

function Section({
  title,
  hint,
  projectId,
  tasks,
  emptyLabel,
  addAsToday,
}: {
  title: string;
  hint: string;
  projectId: string;
  tasks: ProjectTaskRecord[];
  emptyLabel: string;
  addAsToday: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <SectionLabel>
          {title}
        </SectionLabel>
        <span className="text-[0.6875rem]" style={{ color: "var(--text-ghost)" }}>
          {hint}
        </span>
      </div>
      {tasks.length === 0 ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
          {emptyLabel}
        </p>
      ) : (
        <ol className="space-y-1">
          {tasks.map((task) => (
            <ProjectTaskRow key={task.id} projectId={projectId} task={task} />
          ))}
        </ol>
      )}
      <QuickAdd projectId={projectId} asToday={addAsToday} />
    </div>
  );
}

function ProjectTaskRow({ projectId, task }: { projectId: string; task: ProjectTaskRecord }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  // The rename field grows to show the whole title.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  }, [editing, draft]);

  function saveRename() {
    const next = draft.trim();
    setEditing(false);
    if (next && next !== task.title) {
      startTransition(() => renameTaskAction(projectId, task.id, next, task.source));
    } else {
      setDraft(task.title);
    }
  }

  return (
    <TaskRow
      as="li"
      size="sm"
      className="group rounded-md px-2 py-1.5"
      style={{ opacity: pending ? 0.55 : 1 }}
      done={task.done}
      check={
        <TaskCheck
          checked={task.done}
          onClick={() =>
            startTransition(() => toggleTaskAction(projectId, task.id, !task.done, task.source))
          }
          aria-label={task.done ? "Mark not done" : "Mark done"}
        />
      }
      title={task.title}
      onTitleClick={editing ? undefined : () => setEditing(true)}
      body={
        editing ? (
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value.replace(/[\r\n]+/g, " "))}
            onBlur={saveRename}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                saveRename();
              } else if (event.key === "Escape") {
                setDraft(task.title);
                setEditing(false);
              }
            }}
            className="field resize-none overflow-hidden [overflow-wrap:anywhere]"
            style={{ minHeight: "2rem", paddingBlock: "0.25rem" }}
          />
        ) : undefined
      }
      trailing={
        <>
          {task.source === "do" && !editing ? (
            <Link
              href="/app/do"
              title="This task lives on your Do List"
              className="shrink-0 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium"
              style={{ background: "var(--bg-tint)", color: "var(--text-faint)" }}
            >
              Do List
            </Link>
          ) : null}

          {!task.done && !editing ? (
            <button
              type="button"
              onClick={() =>
                startTransition(() =>
                  setTaskTodayAction(projectId, task.id, !task.isToday, task.source),
                )
              }
              className="shrink-0 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 [@media(pointer:coarse)]:opacity-100"
              style={{ background: "var(--bg-tint)", color: "var(--text-muted)" }}
            >
              {task.isToday ? "← Backlog" : "→ Today"}
            </button>
          ) : null}
        </>
      }
    />
  );
}

function QuickAdd({ projectId, asToday }: { projectId: string; asToday: boolean }) {
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    const title = value.trim();
    if (!title) return;
    setValue("");
    startTransition(() => createTaskAction(projectId, title, asToday));
  }

  return (
    <div className="flex items-center gap-2 pl-1">
      <span style={{ color: "var(--text-ghost)" }}>+</span>
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={asToday ? "Add a task for today…" : "Add a backlog task…"}
        className="flex-1 bg-transparent text-[0.875rem] outline-none"
        style={{ color: "var(--text)", minHeight: "1.75rem" }}
        disabled={pending}
      />
    </div>
  );
}
