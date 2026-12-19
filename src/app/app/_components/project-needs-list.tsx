import Link from "next/link";
import { TOOL_LABELS, type NeedLine, type ProjectNeeds } from "@/lib/project-tools";

// Lines from a project's tools that wait on you (rules in
// src/lib/project-tools.ts). Each opens in its tool, in a new tab.
export function NeedLines({ lines }: { lines: NeedLine[] }) {
  return (
    <ul className="space-y-1">
      {lines.map((line, index) => (
        <li key={`${line.kind}-${index}`}>
          <a
            href={line.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-baseline gap-2 rounded-md py-1 hover:opacity-80"
          >
            <span
              className="shrink-0 rounded px-1.5 text-[0.6875rem] font-medium"
              style={{ background: "var(--bg-tint-strong)", color: "var(--text-muted)" }}
            >
              {TOOL_LABELS[line.kind]}
            </span>
            <span
              className="min-w-0 truncate text-[0.8125rem]"
              style={{ color: line.urgent ? "var(--accent-strong)" : "var(--text)" }}
            >
              {line.text}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The For you row's body: one block per project with something waiting. */
export function ProjectNeedsList({ projects }: { projects: ProjectNeeds[] }) {
  return (
    <div className="space-y-3" data-testid="project-needs">
      {projects.map((project) => (
        <div key={project.projectId} className="space-y-1">
          {projects.length > 1 ? (
            <Link
              href={`/app/projects/${project.projectId}`}
              className="text-[0.75rem] font-semibold hover:underline"
              style={{ color: "var(--text-muted)" }}
            >
              {project.name}
            </Link>
          ) : null}
          <NeedLines lines={project.lines} />
        </div>
      ))}
    </div>
  );
}
