import Link from "@/components/app-link";
import { ProjectChip } from "@/components/ui";
import type { DeadlinesView } from "@/lib/deadlines";

// The For you row's body for deadlines (rules in src/lib/deadlines.ts): each
// project's finish date counted down, then Now projects with no date, each
// linking to its page where the date is set.
export function DeadlinesList({ view }: { view: DeadlinesView }) {
  return (
    <div className="space-y-2" data-testid="deadlines-list">
      {view.rows.length > 0 ? (
        <ul className="space-y-1">
          {view.rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/app/projects/${row.id}`}
                className="flex items-baseline justify-between gap-3 rounded-md py-1 hover:opacity-80"
              >
                <ProjectChip
                  name={row.name}
                  linked={false}
                  size="md"
                  className="font-medium"
                  style={{ color: "var(--text)" }}
                />
                <span
                  className="shrink-0 tabular-nums text-[0.75rem]"
                  style={{ color: row.overdue || row.days <= 7 ? "var(--accent-strong)" : "var(--text-muted)" }}
                >
                  {row.when} · {row.dateLabel}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {view.undated.length > 0 ? (
        <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
          No date yet:{" "}
          {view.undated.map((project, index) => (
            <span key={project.id}>
              {index > 0 ? ", " : ""}
              <ProjectChip name={project.name} id={project.id} />
            </span>
          ))}
          . Big goals start when there&apos;s a date someone else holds you to: a race, a demo, a talk.
        </p>
      ) : null}
    </div>
  );
}
