import { describe, expect, it } from "vitest";
import { chipsWithEvidence, evidenceFor, evidenceLine, type PlannedBlock, type WorkMoment } from "@/lib/project-evidence";

const at = (h: number, m = 0) => new Date(2026, 11, 21, h, m);
const moment = (project: string, kind: WorkMoment["kind"], h: number, m = 0): WorkMoment => ({
  projectId: project.toLowerCase(),
  project,
  kind,
  at: at(h, m),
});
const block = (title: string, start: Date, end: Date, category: string | null = null): PlannedBlock => ({ title, category, start, end });
const stretch = { start: at(9), end: at(10) };

describe("evidenceFor", () => {
  it("says nothing when nothing points at the stretch", () => {
    expect(evidenceFor(stretch, { blocks: [], moments: [moment("Dash", "commit", 8, 59)] })).toEqual([]);
    expect(evidenceLine([])).toBeNull();
  });

  it("names the busiest project, and counts a commit landing just after", () => {
    const moments = [
      moment("Aucosto", "pull", 9, 30),
      moment("Dash", "commit", 9, 10),
      moment("Dash", "commit", 10, 5),
      moment("Dash", "issue", 9, 40),
      moment("Dash", "commit", 10, 10),
    ];
    const found = evidenceFor(stretch, { blocks: [], moments });
    expect(found.map((row) => row.label)).toEqual(["Dash", "Aucosto"]);
    expect(found[0]).toMatchObject({ projectId: "dash", why: "2 commits, 1 issue update" });
  });

  it("puts the block planned over the stretch first", () => {
    const blocks = [block("Commute", at(8), at(9, 10)), block("Read", at(9, 15), at(10), "reading")];
    const found = evidenceFor(stretch, { blocks, moments: [moment("Dash", "task", 9, 20)] });
    expect(found.map((row) => row.label)).toEqual(["Read", "Dash"]);
    expect(found[0]).toMatchObject({ category: "reading", projectId: null, why: "planned then" });
    expect(evidenceLine(found)).toBe("Maybe Read (planned then) or Dash (1 task done)");
  });

  it("ignores a block that covers less than half the stretch", () => {
    expect(evidenceFor(stretch, { blocks: [block("Lunch", at(9, 40), at(11))], moments: [] })).toEqual([]);
  });

  it("folds a block and a project of the same name into one answer", () => {
    const found = evidenceFor(stretch, { blocks: [block("dash", at(9), at(11))], moments: [moment("Dash", "commit", 9, 5)] });
    expect(found).toEqual([{ label: "dash", category: null, projectId: "dash", why: "planned then, 1 commit" }]);
  });
});

describe("chipsWithEvidence", () => {
  it("leads with the evidence and drops the same name from the usual ones", () => {
    const chips = chipsWithEvidence([{ label: "Dash" }], [{ label: "Lucid" }, { label: "dash " }, { label: "Walk" }, { label: "Read" }, { label: "Rest" }]);
    expect(chips.map((chip) => chip.label)).toEqual(["Dash", "Lucid", "Walk", "Read"]);
  });
});
