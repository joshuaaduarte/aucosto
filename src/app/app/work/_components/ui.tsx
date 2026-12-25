import type {
  WorkAreaSummary,
  WorkMeetingSummary,
  WorkPersonSummary,
  WorkProjectSummary,
} from "@/lib/work";
import { Card, PersonChip, ProjectChip, SectionLabel } from "@/components/ui";

// Small server-side presentational pieces shared by the Work Hub sections.
// Dense, hairline-separated blocks — no decorative cards.

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="fade-in">
      <SectionLabel as="h2" className="mb-1.5" action={aside}>
        {title}
      </SectionLabel>
      <Card padding="none">{children}</Card>
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-3 py-2.5 text-[0.8125rem]" style={{ color: "var(--text-faint)" }}>
      {children}
    </p>
  );
}

export function Meta({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[0.6875rem]" style={{ color: "var(--text-faint)" }}>
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const emphasized = status === "active" || status === "open";
  return (
    <span
      className="pill shrink-0 text-[0.6875rem] capitalize"
      style={
        emphasized
          ? { background: "var(--bg-tint-strong)", color: "var(--text)" }
          : { color: "var(--text-muted)" }
      }
    >
      {status}
    </span>
  );
}

export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="mb-0.5 block text-[0.6875rem] font-medium uppercase tracking-wider"
      style={{ color: "var(--text-faint)" }}
    >
      {children}
    </span>
  );
}

/** Collapsed inline editor / creator — native <details>, no client JS. */
export function Disclosure({
  summary,
  children,
}: {
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group">
      <summary
        className="cursor-pointer list-none text-[0.8125rem] font-medium select-none"
        style={{ color: "var(--text-muted)" }}
      >
        {summary}
      </summary>
      <div
        className="mt-2 rounded-lg p-3"
        style={{ background: "var(--bg-tint)", border: "1px solid var(--border-faint)" }}
      >
        {children}
      </div>
    </details>
  );
}

// ── Name maps for rendering cross-object links ────────────────────────────

export interface WorkNameMaps {
  areas: Map<string, string>;
  projects: Map<string, string>;
  people: Map<string, string>;
  meetings: Map<string, string>;
  /** Work project id → linked Aucosto Project id (only linked ones). */
  linkedProjects: Map<string, string>;
  /** Work person id → linked Rolodex person id (only linked ones). */
  rolodexPeople: Map<string, string>;
}

export function buildNameMaps(
  areas: WorkAreaSummary[],
  projects: WorkProjectSummary[],
  people: WorkPersonSummary[],
  meetings: WorkMeetingSummary[],
): WorkNameMaps {
  return {
    areas: new Map(areas.map((a) => [a.id, a.name])),
    projects: new Map(projects.map((p) => [p.id, p.name])),
    people: new Map(people.map((p) => [p.id, p.name])),
    meetings: new Map(meetings.map((m) => [m.id, m.title])),
    linkedProjects: new Map(
      projects.flatMap((p) => (p.linkedProjectId ? [[p.id, p.linkedProjectId] as const] : [])),
    ),
    rolodexPeople: new Map(
      people.flatMap((p) => (p.rolodexPersonId ? [[p.id, p.rolodexPersonId] as const] : [])),
    ),
  };
}

/**
 * The cross-object refs on a task / note / meeting row: an area or meeting as
 * quiet "· name" text, a project as the shared ProjectChip (links to the
 * Aucosto project when linked) and a person as the shared PersonChip (links
 * to their Rolodex record when linked). Order: area, project, person, meeting.
 */
export function LinkRefs({
  refs,
  maps,
}: {
  refs: {
    areaId?: string | null;
    projectId?: string | null;
    personId?: string | null;
    meetingId?: string | null;
  };
  maps: WorkNameMaps;
}) {
  const area = refs.areaId ? maps.areas.get(refs.areaId) : undefined;
  const project = refs.projectId ? maps.projects.get(refs.projectId) : undefined;
  const person = refs.personId ? maps.people.get(refs.personId) : undefined;
  const meeting = refs.meetingId ? maps.meetings.get(refs.meetingId) : undefined;
  return (
    <>
      {area && <Meta>· {area}</Meta>}
      {project && (
        <ProjectChip
          name={project}
          id={refs.projectId ? maps.linkedProjects.get(refs.projectId) : null}
        />
      )}
      {person && (
        <PersonChip
          name={person}
          id={refs.personId ? maps.rolodexPeople.get(refs.personId) : null}
        />
      )}
      {meeting && <Meta>· {meeting}</Meta>}
    </>
  );
}

/** Optional link selects (area / project / person / meeting) for task & note forms. */
export function LinkSelects({
  maps,
  defaults,
  include = ["area", "project", "person", "meeting"],
}: {
  maps: WorkNameMaps;
  defaults?: {
    areaId?: string | null;
    projectId?: string | null;
    personId?: string | null;
    meetingId?: string | null;
  };
  include?: Array<"area" | "project" | "person" | "meeting">;
}) {
  const groups: Array<{ key: "area" | "project" | "person" | "meeting"; name: string; label: string; map: Map<string, string>; value: string | null | undefined }> = [
    { key: "area", name: "areaId", label: "Area", map: maps.areas, value: defaults?.areaId },
    { key: "project", name: "projectId", label: "Project", map: maps.projects, value: defaults?.projectId },
    { key: "person", name: "personId", label: "Person", map: maps.people, value: defaults?.personId },
    { key: "meeting", name: "meetingId", label: "Meeting", map: maps.meetings, value: defaults?.meetingId },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {groups
        .filter((g) => include.includes(g.key) && g.map.size > 0)
        .map((g) => (
          <label key={g.name} className="block">
            <FieldLabel>{g.label}</FieldLabel>
            <select name={g.name} defaultValue={g.value ?? ""} className="field">
              <option value="">—</option>
              {[...g.map.entries()].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
    </div>
  );
}
