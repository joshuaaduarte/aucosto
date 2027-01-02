// Assistant action executor — Project and project-planning actions.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { seasonStatus, validateSeason } from "@/lib/project-season";
import { boardStatusMeta, isNowStatus, normalizeBoardStatus, nowSlotError } from "@/lib/projects";
import { updateProject, listBoardProjects, createBoardProject, deleteProject, getProjectDeleteImpact, countUnlinkedCategoryTime, linkCategoryTimeToProject, setSeason } from "@/lib/services/projects";
import { setNextStep } from "@/lib/services/project-steps";
import { updateProjectPlan, addProjectQuestion, addProjectBlocker, getProjectPlan } from "@/lib/services/project-planning";
import { AddProjectBlockerInput, AddProjectMilestoneInput, AddProjectQuestionInput, CreateProjectInput, DeleteProjectInput, LinkTimeToProjectInput, SetProjectNextActionInput, SetProjectLinksInput, LogProjectTalkInput, SetProjectTimelineInput, SetProjectWorkInput, SetSeasonInput, UpdateProjectInput, UpdateProjectPlanInput } from "./schemas";
import { err, err2, errAmbiguous, fmtMinutes, resolveProjectRef, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";
import { getProjectLinks, setProjectLinks } from "@/lib/services/project-tools";
import { logTalk, setTalkGoal } from "@/lib/services/project-talks";
import { setProjectTimeline } from "@/lib/services/project-timeline";
import { cleanStages, stageDates, stagesProblem, type TimelineStage } from "@/lib/project-timeline";
import { setProjectArea, setProjectWork } from "@/lib/services/work-hours";
import { AREA_LABEL, isTaskArea } from "@/lib/task-areas";
import { TOOL_KINDS, TOOL_LABELS, normalizeLinks, type ProjectLinksMeta } from "@/lib/project-tools";

export async function previewUpdateProject(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = UpdateProjectInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { projectName, projectId, status, notes, timeBudgetMinutes, targetDate } = parsed.data;

  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);

  const project = ref.project;
  const changes: string[] = [];
  if (status) changes.push(`status → ${boardStatusMeta(status).label} (${status})`);
  if (notes !== undefined) changes.push(`notes updated`);
  if (timeBudgetMinutes !== undefined) {
    changes.push(timeBudgetMinutes > 0 ? `budget → ${fmtMinutes(timeBudgetMinutes)}/week` : "budget cleared");
  }
  if (targetDate !== undefined) changes.push(targetDate ? `date → ${targetDate}` : "date cleared");
  if (changes.length === 0) {
    return err(
      "No changes specified — pass at least one of: status, notes, timeBudgetMinutes, targetDate",
    );
  }

  // Now holds at most three projects: say so before the confirm, not after.
  if (status) {
    const board = await listBoardProjects(userId);
    const current = board.find((p) => p.id === project.id);
    const slotError = nowSlotError({
      currentStatus: current?.status ?? null,
      nextStatus: status,
      otherNowCount: board.filter((p) => p.id !== project.id && isNowStatus(p.status)).length,
    });
    if (slotError) return err(slotError);
  }

  return {
    ok: true,
    previewText: `Update project "${project.name}": ${changes.join(", ")}`,
    normalizedInput: {
      projectId: project.id,
      projectName: project.name,
      status: status ?? null,
      notes: notes ?? null,
      timeBudgetMinutes: timeBudgetMinutes ?? null,
      targetDate: targetDate ?? null,
    },
    warnings: [],
  };
}

export async function previewCreateProject(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = CreateProjectInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { name, intent, status, energyType, timeBudgetMinutes, targetDate } = parsed.data;

  const warnings: string[] = [];
  const projects = await listBoardProjects(userId);
  if (projects.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) {
    warnings.push(`A project named "${name.trim()}" already exists`);
  }

  const lines: string[] = [`Create project "${name.trim()}"`];
  if (intent) lines.push(`Intent: ${intent.slice(0, 80)}${intent.length > 80 ? "…" : ""}`);
  if (status) lines.push(`Status: ${status}`);
  if (timeBudgetMinutes) lines.push(`Time budget: ${fmtMinutes(timeBudgetMinutes)}/week`);
  if (targetDate) lines.push(`Target date: ${targetDate}`);

  return {
    ok: true,
    previewText: lines.join("\n"),
    normalizedInput: {
      name: name.trim(),
      intent: intent ?? null,
      status: status ?? null,
      energyType: energyType ?? null,
      timeBudgetMinutes: timeBudgetMinutes ?? null,
      targetDateIso: targetDate ? new Date(`${targetDate}T12:00:00`).toISOString() : null,
    },
    warnings,
  };
}

export async function previewDeleteProject(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = DeleteProjectInput.safeParse(raw);
  if (!parsed.success) {
    return zodErr(parsed.error);
  }
  const { projectName, projectId, deleteTasks } = parsed.data;

  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;

  // Blast radius: project tasks cascade-delete with the project; to-do items
  // are deleted only with deleteTasks (otherwise unlinked); time entries are
  // always kept but unlinked.
  const impact = await getProjectDeleteImpact(userId, project.id);
  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;

  const lines = [
    `Delete project "${project.name}"`,
    "Blast radius:",
    `- ${plural(impact.projectTaskCount, "project task", "project tasks")} will be permanently deleted`,
    deleteTasks
      ? `- ${plural(impact.doItemCount, "to-do item", "to-do items")} will also be deleted`
      : `- ${plural(impact.doItemCount, "to-do item", "to-do items")} will be kept but unlinked from the project`,
    `- ${plural(impact.timeEntryCount, "time entry", "time entries")} will be kept but unlinked from the project`,
  ];

  const warnings = [
    `This permanently deletes the project "${project.name}". This cannot be undone.`,
  ];
  if (impact.projectTaskCount > 0) {
    warnings.push(
      `The project's ${plural(impact.projectTaskCount, "task", "tasks")} will be deleted with it — they cannot be recovered.`,
    );
  }
  if (deleteTasks) {
    warnings.push("All to-do items linked to this project will also be deleted.");
  } else {
    warnings.push("To-do items linked to this project will be kept (unlinked).");
  }

  return {
    ok: true,
    previewText: lines.join("\n"),
    normalizedInput: {
      projectId: project.id,
      projectName: project.name,
      deleteTasks,
    },
    warnings,
  };
}

// ── Execute handlers ──────────────────────────────────────────────────────

export async function executeUpdateProject(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const patch: Parameters<typeof updateProject>[2] = {};
  if (n.status) patch.status = normalizeBoardStatus(String(n.status));
  if (n.notes !== undefined && n.notes !== null) patch.notes = String(n.notes);
  if (typeof n.timeBudgetMinutes === "number") {
    patch.timeBudgetMinutes = n.timeBudgetMinutes > 0 ? n.timeBudgetMinutes : null;
  }
  if (typeof n.targetDate === "string") {
    patch.targetDate = n.targetDate ? new Date(`${n.targetDate}T12:00:00`) : null;
  }

  const updated = await updateProject(userId, String(n.projectId), patch);
  if (!updated) return err2(`Project "${n.projectId}" not found`);
  return {
    ok: true,
    recordId: updated.id,
    recordType: "Project",
    summary: `Updated project "${updated.name}"`,
  };
}

export async function executeCreateProject(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const id = await createBoardProject(userId, {
    name: String(n.name),
    intent: n.intent ? String(n.intent) : null,
    status: n.status ? String(n.status) : null,
    energyType: n.energyType ? String(n.energyType) : null,
    timeBudgetMinutes: typeof n.timeBudgetMinutes === "number" ? n.timeBudgetMinutes : null,
    targetDate: n.targetDateIso ? new Date(String(n.targetDateIso)) : null,
  });
  return {
    ok: true,
    recordId: id,
    recordType: "Project",
    summary: `Created project "${n.name}"`,
  };
}

export async function executeDeleteProject(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await deleteProject(userId, String(n.projectId), {
    deleteTasks: n.deleteTasks === true,
  });
  return {
    ok: true,
    recordId: String(n.projectId),
    recordType: "Project",
    summary: `Deleted project "${n.projectName}"`,
  };
}

export async function previewUpdateProjectPlan(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = UpdateProjectPlanInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);

  const ref = await resolveProjectRef(userId, {
    projectName: parsed.data.projectName,
    projectId: parsed.data.projectId,
  });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;
  const { goal, whyItMatters, nextMilestone, nextAction, planNotes } = parsed.data;
  const changes: string[] = [];
  if (goal !== undefined) changes.push("goal");
  if (whyItMatters !== undefined) changes.push("why it matters");
  if (nextMilestone !== undefined) changes.push("next milestone");
  if (nextAction !== undefined) changes.push(`next action → "${nextAction}"`);
  if (planNotes !== undefined) changes.push("plan notes");
  if (changes.length === 0) return err("No changes specified");

  return {
    ok: true,
    previewText: `Update planning for "${project.name}": ${changes.join(", ")}`,
    normalizedInput: {
      projectId: project.id,
      projectName: project.name,
      goal: goal ?? null,
      whyItMatters: whyItMatters ?? null,
      nextMilestone: nextMilestone ?? null,
      nextAction: nextAction ?? null,
      planNotes: planNotes ?? null,
    },
    warnings: [],
  };
}

export async function executeUpdateProjectPlan(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const patch: Parameters<typeof updateProjectPlan>[2] = {};
  if (n.goal !== null && n.goal !== undefined) patch.goal = String(n.goal);
  if (n.whyItMatters !== null && n.whyItMatters !== undefined) patch.whyItMatters = String(n.whyItMatters);
  if (n.nextMilestone !== null && n.nextMilestone !== undefined) patch.nextMilestone = String(n.nextMilestone);
  if (n.planNotes !== null && n.planNotes !== undefined) patch.planNotes = String(n.planNotes);

  if (Object.keys(patch).length > 0) await updateProjectPlan(userId, String(n.projectId), patch);
  // A next step is a task, so it can be ticked, started and booked.
  if (typeof n.nextAction === "string") {
    if (n.nextAction.trim()) await setNextStep(userId, String(n.projectId), n.nextAction);
    else await updateProjectPlan(userId, String(n.projectId), { nextAction: null });
  }
  return { ok: true, recordId: String(n.projectId), recordType: "Project", summary: `Updated planning for "${n.projectName}"` };
}

export async function previewAddProjectMilestone(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = AddProjectMilestoneInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);

  const ref = await resolveProjectRef(userId, {
    projectName: parsed.data.projectName,
    projectId: parsed.data.projectId,
  });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;

  const current = await getProjectPlan(userId, project.id);
  const before = current?.nextMilestone ?? null;
  return {
    ok: true,
    previewText: `Set next milestone for "${project.name}": "${parsed.data.milestone}"${before ? `\n(was: "${before}")` : ""}`,
    normalizedInput: { projectId: project.id, projectName: project.name, milestone: parsed.data.milestone },
    warnings: [],
  };
}

export async function executeAddProjectMilestone(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await updateProjectPlan(userId, String(n.projectId), { nextMilestone: String(n.milestone) });
  return { ok: true, recordId: String(n.projectId), recordType: "Project", summary: `Set milestone for "${n.projectName}"` };
}

export async function previewAddProjectQuestion(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = AddProjectQuestionInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);

  const ref = await resolveProjectRef(userId, {
    projectName: parsed.data.projectName,
    projectId: parsed.data.projectId,
  });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;

  const warnings: string[] = [];
  const current = await getProjectPlan(userId, project.id);
  if (
    current?.openQuestions.some(
      (q) => q.toLowerCase() === parsed.data.question.trim().toLowerCase(),
    )
  ) {
    warnings.push(
      `This question is already on "${project.name}"'s open questions list — adding it again will create a duplicate`,
    );
  }

  return {
    ok: true,
    previewText: `Add question to "${project.name}": "${parsed.data.question}"`,
    normalizedInput: { projectId: project.id, projectName: project.name, question: parsed.data.question },
    warnings,
  };
}

export async function executeAddProjectQuestion(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await addProjectQuestion(userId, String(n.projectId), String(n.question));
  return { ok: true, recordId: String(n.projectId), recordType: "Project", summary: `Added question to "${n.projectName}"` };
}

export async function previewAddProjectBlocker(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = AddProjectBlockerInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);

  const ref = await resolveProjectRef(userId, {
    projectName: parsed.data.projectName,
    projectId: parsed.data.projectId,
  });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;

  const warnings: string[] = [];
  const current = await getProjectPlan(userId, project.id);
  if (
    current?.blockers.some(
      (b) => b.toLowerCase() === parsed.data.blocker.trim().toLowerCase(),
    )
  ) {
    warnings.push(
      `This blocker is already on "${project.name}"'s blockers list — adding it again will create a duplicate`,
    );
  }

  return {
    ok: true,
    previewText: `Add blocker to "${project.name}": "${parsed.data.blocker}"`,
    normalizedInput: { projectId: project.id, projectName: project.name, blocker: parsed.data.blocker },
    warnings,
  };
}

export async function executeAddProjectBlocker(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await addProjectBlocker(userId, String(n.projectId), String(n.blocker));
  return { ok: true, recordId: String(n.projectId), recordType: "Project", summary: `Added blocker to "${n.projectName}"` };
}

export async function previewSetProjectNextAction(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = SetProjectNextActionInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);

  const ref = await resolveProjectRef(userId, {
    projectName: parsed.data.projectName,
    projectId: parsed.data.projectId,
  });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const project = ref.project;

  const current = await getProjectPlan(userId, project.id);
  const before = current?.nextAction ?? null;
  return {
    ok: true,
    previewText: `Set next action for "${project.name}": "${parsed.data.nextAction}"${before ? `\n(was: "${before}")` : ""}`,
    normalizedInput: { projectId: project.id, projectName: project.name, nextAction: parsed.data.nextAction },
    warnings: [],
  };
}

export async function executeSetProjectNextAction(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await setNextStep(userId, String(n.projectId), String(n.nextAction));
  return { ok: true, recordId: String(n.projectId), recordType: "Project", summary: `Set next action for "${n.projectName}"` };
}

// ── Rolodex preview/execute handlers ─────────────────────────────────────

function linkSinceDate(since: string | undefined): Date {
  if (since) return new Date(`${since}T00:00:00`);
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 90);
  return d;
}

export async function previewLinkTimeToProject(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = LinkTimeToProjectInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { projectName, projectId, categoryName, since } = parsed.data;
  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const sinceDate = linkSinceDate(since);
  if (Number.isNaN(sinceDate.getTime())) return err(`Invalid since "${since}"`);
  const found = await countUnlinkedCategoryTime(userId, categoryName.trim(), sinceDate);
  const sinceLabel = sinceDate.toLocaleDateString("en-CA");
  if (found.entries === 0) {
    return err(
      `No unlinked "${categoryName.trim()}" time since ${sinceLabel} — nothing to link to "${ref.project.name}".`,
    );
  }
  return {
    ok: true,
    previewText: `Count ${found.entries} "${categoryName.trim()}" ${found.entries === 1 ? "entry" : "entries"} (${fmtMinutes(found.minutes)}) since ${sinceLabel} toward "${ref.project.name}"`,
    normalizedInput: {
      projectId: ref.project.id,
      projectName: ref.project.name,
      category: categoryName.trim(),
      sinceIso: sinceDate.toISOString(),
    },
    warnings: [],
  };
}

export async function executeLinkTimeToProject(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const linked = await linkCategoryTimeToProject(
    userId,
    String(n.projectId),
    String(n.category),
    new Date(String(n.sinceIso)),
  );
  return {
    ok: true,
    recordId: String(n.projectId),
    recordType: "Project",
    summary: `Linked ${linked} ${linked === 1 ? "entry" : "entries"} to "${String(n.projectName)}"`,
  };
}

export async function previewSetSeason(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetSeasonInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const season = { name: parsed.data.name.trim(), start: parsed.data.start, end: parsed.data.end };
  const invalid = validateSeason(season);
  if (invalid) return err(invalid);
  const status = seasonStatus(season, new Date());
  return {
    ok: true,
    previewText: `Set the season to ${status.label} (${status.timing.toLowerCase()})`,
    normalizedInput: season,
    warnings: [],
  };
}

export async function executeSetSeason(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const saved = await setSeason(userId, {
    name: String(n.name),
    start: String(n.start),
    end: String(n.end),
  });
  return {
    ok: true,
    recordId: null,
    recordType: "Season",
    summary: `Season set: ${saved.name} (${saved.start} to ${saved.end})`,
  };
}

async function mergedLinks(
  userId: string,
  projectId: string,
  input: Record<string, unknown>,
): Promise<ProjectLinksMeta> {
  const { meta } = await getProjectLinks(userId, projectId);
  const next: ProjectLinksMeta = { ...meta };
  for (const kind of TOOL_KINDS) {
    if (typeof input[kind] === "string") next[kind] = input[kind] as string;
  }
  return next;
}

export async function previewSetProjectLinks(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetProjectLinksInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { projectName, projectId, ...fields } = parsed.data;
  if (!TOOL_KINDS.some((kind) => fields[kind] !== undefined)) {
    return err("Pass at least one of: github, linear, vercel, slack, notion");
  }
  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const merged = await mergedLinks(userId, ref.project.id, fields);
  const { meta, errors } = normalizeLinks(merged);
  const bad = Object.entries(errors);
  if (bad.length > 0) return err(bad.map(([kind, why]) => `${kind}: ${why}`).join(" "));
  const linked = TOOL_KINDS.filter((kind) => meta[kind]).map((kind) => TOOL_LABELS[kind]);
  return {
    ok: true,
    previewText: linked.length
      ? `Link ${ref.project.name} to ${linked.join(", ")}`
      : `Clear ${ref.project.name}'s tool links`,
    normalizedInput: { projectId: ref.project.id, projectName: ref.project.name, ...fields },
    warnings: [],
  };
}

export async function executeSetProjectLinks(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const projectId = String(n.projectId);
  const merged = await mergedLinks(userId, projectId, n);
  const result = await setProjectLinks(userId, projectId, merged);
  if (!result.ok) {
    return err2(Object.values(result.errors).join(" "));
  }
  const linked = TOOL_KINDS.filter((kind) => result.meta[kind]).map((kind) => TOOL_LABELS[kind]);
  return {
    ok: true,
    recordId: projectId,
    recordType: "ProjectLinks",
    summary: `${String(n.projectName ?? "Project")} linked to ${linked.join(", ") || "no tools"}`,
  };
}

export async function previewLogProjectTalk(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogProjectTalkInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { projectName, projectId, who, learned, perWeek } = parsed.data;
  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const parts = [
    who ? `log a conversation with ${who}` : null,
    perWeek !== undefined ? (perWeek ? `aim for ${perWeek} a week` : "stop counting conversations") : null,
  ].filter(Boolean);
  return {
    ok: true,
    previewText: `${ref.project.name}: ${parts.join(", ")}`,
    normalizedInput: {
      projectId: ref.project.id,
      projectName: ref.project.name,
      who: who ?? null,
      learned: learned ?? null,
      perWeek: perWeek ?? null,
    },
    warnings: [],
  };
}

export async function executeLogProjectTalk(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const projectId = String(n.projectId);
  if (typeof n.perWeek === "number") await setTalkGoal(userId, projectId, n.perWeek);
  const talkId =
    typeof n.who === "string"
      ? await logTalk(userId, projectId, { who: n.who, learned: typeof n.learned === "string" ? n.learned : null })
      : null;
  return {
    ok: true,
    recordId: talkId ?? projectId,
    recordType: "ProjectTalk",
    summary: talkId
      ? `Logged a conversation with ${String(n.who)} for ${String(n.projectName ?? "the project")}`
      : `${String(n.projectName ?? "Project")}: ${Number(n.perWeek)} conversations a week`,
  };
}

export async function previewSetProjectTimeline(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetProjectTimelineInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { projectName, projectId, stages } = parsed.data;
  const problem = stagesProblem(stages);
  if (problem) return err(problem);
  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  const clean = cleanStages(stages);
  return {
    ok: true,
    previewText: clean.length
      ? `${ref.project.name}: ${clean.map((stage) => `${stage.name}, ${stageDates(stage)}`).join("; ")}`
      : `Clear the dates of ${ref.project.name}`,
    normalizedInput: { projectId: ref.project.id, projectName: ref.project.name, stages: clean },
    warnings: [],
  };
}

export async function executeSetProjectTimeline(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const projectId = String(n.projectId);
  const stages = n.stages as TimelineStage[];
  await setProjectTimeline(userId, projectId, stages);
  return {
    ok: true,
    recordId: projectId,
    recordType: "ProjectTimeline",
    summary: stages.length
      ? `${String(n.projectName ?? "Project")}: ${stages.length} ${stages.length === 1 ? "stage" : "stages"} on the timeline`
      : `${String(n.projectName ?? "Project")}: dates cleared`,
  };
}

export async function previewSetProjectWork(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetProjectWorkInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { projectName, projectId, area } = parsed.data;
  const work = area ? area === "work" : parsed.data.work === true;
  const ref = await resolveProjectRef(userId, { projectName, projectId });
  if (!ref.ok) return errAmbiguous(ref.error, ref.candidates);
  return {
    ok: true,
    previewText: work
      ? `Mark ${ref.project.name} as work: its tasks wait for working hours`
      : area
        ? `Put ${ref.project.name} under ${AREA_LABEL[area]}`
        : `Mark ${ref.project.name} as not work`,
    normalizedInput: { projectId: ref.project.id, projectName: ref.project.name, work, ...(area ? { area } : {}) },
    warnings: [],
  };
}

export async function executeSetProjectWork(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  const projectId = String(n.projectId);
  const work = n.work === true;
  const area = isTaskArea(n.area) ? n.area : null;
  if (area) await setProjectArea(userId, projectId, area);
  else await setProjectWork(userId, projectId, work);
  return {
    ok: true,
    recordId: projectId,
    recordType: "ProjectWork",
    summary: area
      ? `${String(n.projectName ?? "Project")} is under ${AREA_LABEL[area]}`
      : `${String(n.projectName ?? "Project")} marked ${work ? "as work" : "not work"}`,
  };
}
