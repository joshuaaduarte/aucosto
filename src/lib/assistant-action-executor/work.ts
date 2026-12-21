// Assistant action executor — Work: the dated job switch.

import "server-only";
import { jobPhase, jobSwitchLine, validateJobSwitch } from "@/lib/job-switch";
import { localDayKey } from "@/lib/plan-baseline";
import { clearJobSwitch, getJobSwitch, setJobSwitch } from "@/lib/services/job-switch";
import { getDefaultWorkspace } from "@/lib/services/work";
import { SetJobSwitchInput } from "./schemas";
import { err, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

export async function previewSetJobSwitch(userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = SetJobSwitchInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  if (parsed.data.clear) {
    const current = await getJobSwitch(userId);
    if (!current) return err("No job switch is set.");
    if (jobPhase(current, localDayKey(new Date())) === "started") return err(`${current.to} has already started.`);
    return { ok: true, previewText: `Call off the switch to ${current.to}`, normalizedInput: { clear: true }, warnings: [] };
  }
  const { to, lastDay, startDay } = parsed.data;
  if (!to || !lastDay || !startDay) return err("Pass to, lastDay and startDay (or clear: true)");
  const from = parsed.data.from ?? (await getDefaultWorkspace(userId))?.name ?? "";
  const change = { from, to, lastDay, startDay };
  const problem = validateJobSwitch(change);
  if (problem) return err(problem);
  return { ok: true, previewText: jobSwitchLine(change), normalizedInput: change, warnings: [] };
}

export async function executeSetJobSwitch(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  if (n.clear === true) {
    await clearJobSwitch(userId);
    return { ok: true, recordId: null, recordType: "JobSwitch", summary: "Job switch called off" };
  }
  const change = await setJobSwitch(userId, {
    from: String(n.from),
    to: String(n.to),
    lastDay: String(n.lastDay),
    startDay: String(n.startDay),
  });
  return { ok: true, recordId: null, recordType: "JobSwitch", summary: jobSwitchLine(change) };
}
