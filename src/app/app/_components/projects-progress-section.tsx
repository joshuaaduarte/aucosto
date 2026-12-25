import Link from "next/link";
import { SectionLabel } from "@/components/ui";
import { progressLine } from "@/lib/project-steps";
import type { ProjectStepRow } from "@/lib/project-steps-data";
import { NextStepControl } from "../projects/_components/next-step";

// The projects in Now on Today: each one's next step, ready to tick, start or
// put on the calendar. A For you row on a normal day; folded under More on a
// day off, a low day, or once every project has moved or has a time.

type ListProps = {
  rows: ProjectStepRow[];
  now: Date;
  /** Days off ask the week for less. */
  restDays: ReadonlySet<string>;
  /** A day off or a low day: no counting. */
  quiet?: boolean;
};

export function ProjectPushList({ rows, now, restDays, quiet = false }: ListProps) {
  return (
    <ul className="space-y-4">
      {rows.map(({ project, view }) => {
        const facts = quiet ? null : progressLine(project, now, restDays);
        return (
          <li key={project.id} className="space-y-1.5">
            <div>
              <Link
                href={`/app/projects/${project.id}`}
                className="text-[0.8125rem] font-semibold hover:underline"
                style={{ color: "var(--text)" }}
              >
                {project.name}
              </Link>
              {facts ? (
                <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
                  {facts}
                </p>
              ) : null}
            </div>
            <NextStepControl view={view} />
          </li>
        );
      })}
    </ul>
  );
}

/** The same list with a heading, for the More section. */
export function ProjectsProgressSection(props: ListProps) {
  const { rows } = props;
  if (rows.length === 0) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Projects in Now</SectionLabel>
        <Link
          href="/app/projects"
          className="text-[0.75rem] font-medium hover:underline"
          style={{ color: "var(--text-muted)" }}
        >
          All projects →
        </Link>
      </div>
      <ProjectPushList {...props} />
    </section>
  );
}
