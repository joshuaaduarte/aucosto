import { TOOL_ENV_KEYS, TOOL_LABELS } from "@/lib/project-tools";
import type { ProjectToolsView } from "@/lib/services/project-tools";
import { NeedLines } from "../../_components/project-needs-list";
import { ProjectToolsForm } from "./project-tools-form";

// The project page's Tools section: one-tap buttons to the project's GitHub,
// Linear, Vercel, Slack and Notion, what in them waits on you, a calm status
// line per tool, and the form to change the links.
export function ProjectToolsSection({ projectId, view }: { projectId: string; view: ProjectToolsView }) {
  const empty = view.buttons.length === 0;
  return (
    <section className="space-y-3" data-testid="project-tools">
      <h2
        className="text-[0.6875rem] font-semibold uppercase tracking-wider"
        style={{ color: "var(--text-faint)" }}
      >
        Tools
      </h2>

      {empty ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          Link this project&apos;s repo, Linear, Vercel, Slack or Notion to open them in one tap and see what
          waits on you here and on Today.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {view.buttons.map((button) => (
            <a
              key={button.kind}
              href={button.href}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost"
              data-testid={`tool-${button.kind}`}
            >
              {button.label} ↗
            </a>
          ))}
        </div>
      )}

      {view.needs.length > 0 ? (
        <div
          className="rounded-lg px-3 py-2"
          style={{ background: "var(--accent-tint)", border: "1px solid var(--accent-soft)" }}
        >
          <p
            className="mb-1 text-[0.6875rem] font-semibold uppercase tracking-wider"
            style={{ color: "var(--accent-strong)" }}
          >
            Needs you
          </p>
          <NeedLines lines={view.needs} />
        </div>
      ) : null}

      {view.status.length > 0 ? (
        <ul className="space-y-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
          {view.status.map((line) => (
            <li key={line.kind}>
              <span style={{ color: "var(--text-faint)" }}>{TOOL_LABELS[line.kind]} · </span>
              {line.text}
            </li>
          ))}
        </ul>
      ) : null}

      {view.missing.length > 0 ? (
        <ul className="space-y-0.5 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          {view.missing.map((item) => (
            <li key={item.kind}>
              {item.reason === "no-key"
                ? `To see what waits on you in ${TOOL_LABELS[item.kind]}, add ${TOOL_ENV_KEYS[item.kind]} in Vercel's environment variables.`
                : `Couldn't read ${TOOL_LABELS[item.kind]} just now. Check the link and that the key can see it.`}
            </li>
          ))}
        </ul>
      ) : null}

      <ProjectToolsForm projectId={projectId} meta={view.meta} startOpen={empty} />
    </section>
  );
}
