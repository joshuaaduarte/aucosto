import { describe, expect, it } from "vitest";
import {
  daysIntoJob,
  dropOldJobBlocks,
  employerOn,
  jobLeftovers,
  jobPhase,
  jobSwitchLine,
  parseJobSwitch,
  placesOnDay,
  validateJobSwitch,
  type JobSwitch,
  type LeftoverTask,
} from "@/lib/job-switch";
import { matchPlace } from "@/lib/places-travel";
import type { SavedPlaceRecord } from "@/lib/places-sync";
import { filterCoworkerCandidates } from "@/lib/work";
import { movesFromMeta, oldJobOfBatch } from "@/lib/do-tidy";

const change: JobSwitch = { from: "Lucid", to: "Skydio", lastDay: "2027-01-08", startDay: "2027-01-12" };

describe("dates", () => {
  it("keeps the old job until the first day", () => {
    expect(employerOn(change, "2026-12-21")).toBe("Lucid");
    expect(employerOn(change, "2027-01-11")).toBe("Lucid");
    expect(employerOn(change, "2027-01-12")).toBe("Skydio");
    expect(jobPhase(change, "2027-01-08")).toBe("before");
    expect(jobPhase(change, "2027-01-09")).toBe("between");
    expect(jobPhase(change, "2027-01-12")).toBe("started");
    expect(daysIntoJob(change, "2027-01-11")).toBeNull();
    expect(daysIntoJob(change, "2027-01-12")).toBe(0);
    expect(daysIntoJob(change, "2027-01-14")).toBe(2);
  });

  it("says it plainly", () => {
    expect(jobSwitchLine(change)).toBe("Lucid until Fri, Jan 8. Skydio takes over this page on Tue, Jan 12.");
  });

  it("refuses bad input", () => {
    expect(validateJobSwitch(change)).toBeNull();
    expect(validateJobSwitch({ ...change, startDay: "2027-01-08" })).toMatch(/after the last day/);
    expect(validateJobSwitch({ ...change, startDay: "2027-02-31" })).toMatch(/real days/);
    expect(validateJobSwitch({ ...change, to: "lucid" })).toMatch(/different name/);
    expect(parseJobSwitch({ from: "Lucid" })).toBeNull();
    expect(parseJobSwitch(change)).toEqual(change);
  });
});

function place(id: string, name: string, latitude: number, longitude: number): SavedPlaceRecord {
  return { id, name, latitude, longitude, radius: 150, watch: true } as SavedPlaceRecord;
}

describe("placesOnDay", () => {
  const work = place("w", "Work", 37.52, -122.03);
  const lucid = place("l", "Lucid", 37.5205, -122.03);
  const skydio = place("s", "Skydio", 37.54, -122.31);
  const all = [work, lucid, skydio];

  it("points Work at the new place from the first day only", () => {
    expect(matchPlace("Work", placesOnDay(all, change, "2027-01-11"))?.id).toBe("w");
    expect(matchPlace("Work", placesOnDay(all, change, "2027-01-12"))?.id).toBe("s");
    expect(matchPlace("Lunch at Skydio", placesOnDay(all, change, "2027-01-12"))?.id).toBe("s");
  });

  it("leaves a Work pin that isn't at the old building, and an unsaved new place", () => {
    const elsewhere = [place("w", "Work", 37.8, -122.3), lucid, skydio];
    expect(placesOnDay(elsewhere, change, "2027-01-12")).toBe(elsewhere);
    const unsaved = [work, lucid];
    expect(placesOnDay(unsaved, change, "2027-01-12")).toBe(unsaved);
    expect(placesOnDay(all, null, "2027-01-12")).toBe(all);
  });
});

it("drops old-job blocks from the usual day once the new job starts", () => {
  const blocks = [{ title: "Commute to Lucid" }, { title: "Read" }];
  expect(dropOldJobBlocks(blocks, change, "2027-01-11")).toHaveLength(2);
  expect(dropOldJobBlocks(blocks, change, "2027-01-12")).toEqual([{ title: "Read" }]);
});

describe("jobLeftovers", () => {
  const task = (id: string, title: string, extra: Partial<LeftoverTask> = {}): LeftoverTask => ({
    id,
    title,
    notes: null,
    projectId: null,
    bucket: null,
    lane: "today",
    status: "ready",
    habitId: null,
    createdAt: new Date(2026, 11, 10),
    ...extra,
  });
  const cues = {
    workTaskIds: new Set(["linked"]),
    workProjectIds: new Set<string>(),
    workProjectNames: ["Atlas Process Specification Sheets"],
    projectNames: new Map([
      ["atlas", "Atlas Process Specification Sheets"],
      ["start", "Start at Skydio"],
      ["leather", "Leatherworking"],
    ]),
  };
  const tasks = [
    task("linked", "Order parts"),
    task("notes", "Freeze the connector design", { notes: "Lucid" }),
    task("sheets", "Review spec sheets", { projectId: "atlas" }),
    task("handoff", "Write the Lucid handoff document", { projectId: "start", lane: "next" }),
    task("skydio", "Fill in I-9", { projectId: "start", bucket: "work" }),
    task("hobby", "Wallet for Jack", { projectId: "leather", notes: "Jack left Lucid" }),
    task("someday", "Old Lucid idea", { lane: "someday" }),
    task("new-jira", "Jira: set up my board", { createdAt: new Date(2027, 0, 12, 9) }),
    task("done", "Lucid badge", { status: "done" }),
  ];

  it("waits until the last day has passed", () => {
    expect(jobLeftovers(tasks, change, cues, "2027-01-08")).toEqual([]);
  });

  it("finds the old job's tasks and nothing of the new one or a hobby", () => {
    const ids = ["linked", "notes", "sheets", "handoff"];
    expect(jobLeftovers(tasks, change, cues, "2027-01-09").map((t) => t.id)).toEqual(ids);
    expect(jobLeftovers(tasks, change, cues, "2027-01-13").map((t) => t.id)).toEqual(ids);
  });

  it("is stored as a tidy batch that can go back to Today", () => {
    const meta = { source: "old_job", job: "Lucid", moves: [{ id: "a", from: "today", to: "someday" }] };
    expect(movesFromMeta(meta)).toEqual([{ id: "a", from: "today", to: "someday" }]);
    expect(oldJobOfBatch(meta)).toBe("Lucid");
    expect(oldJobOfBatch({ source: "later_cap", moves: [] })).toBeNull();
  });
});

it("doesn't offer the old job's people as coworkers at the new one", () => {
  const person = (id: string, organization: string | null) => ({
    id,
    displayName: id,
    organization,
    relationshipType: "coworker",
    contactKind: "person",
  });
  const people = [person("old", "Lucid Motors"), person("linked", null), person("new", "Skydio"), person("open", null)];
  const out = filterCoworkerCandidates(people, [], "Skydio", { employers: ["Lucid"], personIds: ["linked"] });
  expect(out.map((p) => p.id)).toEqual(["new", "open"]);
});
