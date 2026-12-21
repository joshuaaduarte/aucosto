// The dated job switch (rules in src/lib/job-switch.ts), kept in the event log
// only. Imported by the work service, so it must not import that one.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import {
  JOB_SWITCH_CLEARED_EVENT,
  JOB_SWITCH_EVENT,
  jobPhase,
  parseJobSwitch,
  validateJobSwitch,
  type JobSwitch,
} from "@/lib/job-switch";
import { localDayKey } from "@/lib/plan-baseline";
import { listEventsOfTypes, recordEvent } from "@/lib/services/events";

/** The switch in force, or null. Never throws: null leaves today's job as it is. */
export async function getJobSwitch(userId: string): Promise<JobSwitch | null> {
  requireCan(userId, "work", "read");
  try {
    const events = await listEventsOfTypes(userId, [JOB_SWITCH_EVENT, JOB_SWITCH_CLEARED_EVENT]);
    const latest = events.at(-1);
    return latest?.type === JOB_SWITCH_EVENT ? parseJobSwitch(latest.meta) : null;
  } catch (error) {
    console.error("[job-switch] read failed", error);
    return null;
  }
}

export async function setJobSwitch(userId: string, input: JobSwitch): Promise<JobSwitch> {
  requireCan(userId, "work", "write");
  const change = {
    from: input.from.trim(),
    to: input.to.trim(),
    lastDay: input.lastDay,
    startDay: input.startDay,
  };
  const problem = validateJobSwitch(change);
  if (problem) throw new Error(problem);
  await recordEvent({ userId, tool: "work", type: JOB_SWITCH_EVENT, meta: change });
  return change;
}

/** Call it off. Only before the first day: after that it's history, not a plan. */
export async function clearJobSwitch(userId: string, now: Date = new Date()): Promise<void> {
  requireCan(userId, "work", "write");
  const change = await getJobSwitch(userId);
  if (!change) return;
  if (jobPhase(change, localDayKey(now)) === "started") {
    throw new Error(`${change.to} has already started.`);
  }
  await recordEvent({ userId, tool: "work", type: JOB_SWITCH_CLEARED_EVENT, meta: { to: change.to } });
}
