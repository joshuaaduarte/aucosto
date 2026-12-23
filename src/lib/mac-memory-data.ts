// Loads what names a stretch at the Mac from past answers, and lets "always"
// answers log finished days (rules: src/lib/mac-memory.ts). Composes services
// only. Cosmetic reads: never throw.

import "server-only";
import { loadDayLedger } from "@/lib/day-ledger-data";
import {
  MAC_MEMORY_DAYS,
  MAC_RULE_NOTE,
  RULE_DAYS_BACK,
  answersFrom,
  macDayKey,
  ruleDays,
  ruleFor,
  ruleScopeLabel,
  type MacAnswer,
  type MacRule,
  type MacSession,
} from "@/lib/mac-memory";
import { evidenceFor } from "@/lib/project-evidence";
import { loadDayEvidence } from "@/lib/project-evidence-data";
import { getMacActivitySince } from "@/lib/services/device-activity";
import {
  listMacAutoDays,
  listMacAutoLogs,
  listMacRules,
  markMacAutoDay,
  recordMacAutoLog,
  recordMacAutoUndone,
} from "@/lib/services/mac-memory";
import { listProjectPickerOptions, tagTimeEntry } from "@/lib/services/projects";
import { createPastEntry, deleteEntry, listEntriesBetween } from "@/lib/services/time";

const DAY_MS = 86_400_000;

export type MacMemory = { sessions: MacSession[]; answers: MacAnswer[]; rules: MacRule[] };

export async function loadMacMemory(userId: string, now: Date = new Date()): Promise<MacMemory> {
  try {
    const since = new Date(now.getTime() - MAC_MEMORY_DAYS * DAY_MS);
    const [activity, entries, rules] = await Promise.all([
      getMacActivitySince(userId, since),
      listEntriesBetween(userId, { from: since, to: now }),
      listMacRules(userId),
    ]);
    return { sessions: activity.mac, answers: answersFrom(entries, activity.mac), rules };
  } catch (error) {
    console.error("[mac-memory] load failed", error);
    return { sessions: [], answers: [], rules: [] };
  }
}

/**
 * "Always" answers at work: finished days the Mac has fully reported get their
 * matching untracked stretches logged as estimates. A stretch the plan names
 * differently keeps asking. Runs when the owner opens Today, not from a cron,
 * so logging never counts as showing up. One read when there are no rules.
 * Never throws; returns how many stretches were logged.
 */
export async function autoLogMacTime(userId: string, now: Date = new Date()): Promise<number> {
  try {
    const rules = await listMacRules(userId);
    if (rules.length === 0) return 0;
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - RULE_DAYS_BACK);
    const doneDays = await listMacAutoDays(userId, since);
    // Every candidate day done already: skip the Mac read.
    if (ruleDays({ rules, doneDays, macThrough: now.getTime(), now }).length === 0) return 0;
    const { mac, macThrough } = await getMacActivitySince(userId, since);
    const days = ruleDays({ rules, doneDays, macThrough, now });
    if (days.length === 0) return 0;
    const projects = new Map((await listProjectPickerOptions(userId)).map((project) => [project.name.trim().toLowerCase(), project.id]));
    let logged = 0;
    for (const day of days) {
      const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      const [view, evidence] = await Promise.all([loadDayLedger(userId, day, now), loadDayEvidence(userId, day, next)]);
      // Marked first: a second page opening now must not log the day again.
      await markMacAutoDay(userId, macDayKey(day));
      for (const draft of view?.ledger.drafts ?? []) {
        if (draft.kind !== "mac") continue;
        const planned = evidenceFor(draft, { blocks: evidence.blocks, moments: [] })[0]?.label ?? null;
        const rule = ruleFor(draft, mac, rules, planned);
        // A rule covers its own day onwards, not the days before you said "always".
        if (!rule || next <= rule.setAt) continue;
        try {
          const entry = await createPastEntry(userId, {
            label: rule.label,
            category: rule.category,
            notes: MAC_RULE_NOTE,
            startedAt: draft.start,
            endedAt: draft.end,
          });
          await recordMacAutoLog(userId, { entryId: entry.id, label: rule.label, scope: ruleScopeLabel(rule), start: draft.start, end: draft.end });
          logged += 1;
          const projectId = projects.get(rule.label.trim().toLowerCase());
          if (projectId) await tagTimeEntry(userId, entry.id, projectId);
        } catch (error) {
          console.error("[mac-memory] automatic log failed", error);
        }
      }
    }
    return logged;
  } catch (error) {
    console.error("[mac-memory] automatic log failed", error);
    return 0;
  }
}

/** Row ids in "Filled in for you" for entries a rule logged. */
export const MAC_LOG_PREFIX = "maclog:";

/** Take back one entry a rule logged. Only entries a rule logged can go this way. */
export async function undoMacAutoLog(userId: string, rowId: string): Promise<void> {
  const entryId = rowId.slice(MAC_LOG_PREFIX.length);
  const logs = await listMacAutoLogs(userId, new Date(Date.now() - MAC_MEMORY_DAYS * DAY_MS));
  if (!logs.some((log) => log.entryId === entryId)) throw new Error("That was already undone.");
  await deleteEntry(userId, entryId);
  await recordMacAutoUndone(userId, entryId);
}
