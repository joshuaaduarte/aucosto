// Stretch evidence: what an untracked stretch of the day probably was. The
// block planned over it, a project task ticked off during it, or activity in
// a project's own tools (a commit, a pull request, an issue moved).
//
// Evidence only NAMES a stretch the day strip already found; it never adds
// minutes and nothing logs itself. A commit says when work landed, not how
// long it took, and an agent may have made it.
//
// Pure: no DB, no network. Readers: src/lib/project-tools-api.ts and the
// loader src/lib/project-evidence-data.ts. Tested in
// tests/project-evidence.test.ts.

export type EvidenceKind = "task" | "commit" | "pull" | "issue";

export type WorkMoment = {
  projectId: string;
  project: string;
  kind: EvidenceKind;
  at: Date;
};

export type PlannedBlock = { title: string; category: string | null; start: Date; end: Date };

export type StretchEvidence = {
  /** What one tap logs: the block's title, or the project's name. */
  label: string;
  category: string | null;
  projectId: string | null;
  /** "planned then" / "3 commits, 1 pull request" */
  why: string;
};

const MINUTE = 60_000;
/** Work lands a little after it is done: a commit this soon after a stretch still speaks for it. */
export const EVIDENCE_TAIL_MINUTES = 10;

/** A block speaks for a stretch when it covers this much of it. */
export const PLANNED_MIN_SHARE = 0.5;

const WORDS: Record<EvidenceKind, [string, string]> = {
  task: ["task done", "tasks done"],
  commit: ["commit", "commits"],
  pull: ["pull request", "pull requests"],
  issue: ["issue update", "issue updates"],
};
const KIND_ORDER: EvidenceKind[] = ["task", "commit", "pull", "issue"];

/** Projects active during [start, end), busiest first (ties: the most recent). */
function projectsActive(stretch: { start: Date; end: Date }, moments: WorkMoment[]): StretchEvidence[] {
  const lo = stretch.start.getTime();
  const hi = stretch.end.getTime() + EVIDENCE_TAIL_MINUTES * MINUTE;
  const byProject = new Map<string, { project: string; counts: Record<EvidenceKind, number>; total: number; last: number }>();
  for (const moment of moments) {
    const at = moment.at.getTime();
    if (at < lo || at >= hi) continue;
    const row = byProject.get(moment.projectId) ?? {
      project: moment.project,
      counts: { task: 0, commit: 0, pull: 0, issue: 0 },
      total: 0,
      last: 0,
    };
    row.counts[moment.kind] += 1;
    row.total += 1;
    row.last = Math.max(row.last, at);
    byProject.set(moment.projectId, row);
  }
  return [...byProject.entries()]
    .sort(([, a], [, b]) => b.total - a.total || b.last - a.last)
    .map(([projectId, row]) => ({
      label: row.project,
      category: null,
      projectId,
      why: KIND_ORDER.filter((kind) => row.counts[kind] > 0)
        .map((kind) => `${row.counts[kind]} ${WORDS[kind][row.counts[kind] === 1 ? 0 : 1]}`)
        .join(", "),
    }));
}

/** The planned block covering most of the stretch, if one covers enough of it. */
function plannedOver(stretch: { start: Date; end: Date }, blocks: PlannedBlock[]): PlannedBlock | null {
  const lo = stretch.start.getTime();
  const hi = stretch.end.getTime();
  let best: { block: PlannedBlock; covered: number } | null = null;
  for (const block of blocks) {
    const covered = Math.min(hi, block.end.getTime()) - Math.max(lo, block.start.getTime());
    if (covered < (hi - lo) * PLANNED_MIN_SHARE || covered <= 0) continue;
    if (!best || covered > best.covered) best = { block, covered };
  }
  return best?.block ?? null;
}

/**
 * What a stretch probably was, likeliest first: the block planned over it,
 * then the projects that were active. A block named after an active project
 * is one answer with both reasons. At most `limit`.
 */
export function evidenceFor(
  stretch: { start: Date; end: Date },
  input: { blocks: PlannedBlock[]; moments: WorkMoment[] },
  limit = 2,
): StretchEvidence[] {
  const active = projectsActive(stretch, input.moments);
  const block = plannedOver(stretch, input.blocks);
  if (!block) return active.slice(0, limit);
  const same = active.find((row) => row.label.trim().toLowerCase() === block.title.trim().toLowerCase());
  const planned: StretchEvidence = {
    label: block.title,
    category: block.category,
    projectId: same?.projectId ?? null,
    why: same ? `planned then, ${same.why}` : "planned then",
  };
  return [planned, ...active.filter((row) => row !== same)].slice(0, limit);
}

/** "Maybe Dash (planned then, 3 commits)": the line under a row's title. */
export function evidenceLine(evidence: StretchEvidence[]): string | null {
  if (evidence.length === 0) return null;
  return `Maybe ${evidence.map((row) => `${row.label} (${row.why})`).join(" or ")}`;
}

/** Evidence chips lead; a usual chip naming the same project is dropped. */
export function chipsWithEvidence<T extends { label: string }>(evidence: T[], usual: T[], max = 4): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const chip of [...evidence, ...usual]) {
    const key = chip.label.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(chip);
  }
  return out.slice(0, Math.max(max, evidence.length));
}
