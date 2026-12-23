// "Always" answers for Mac time and what they logged. Event log only:
//   time.mac_rule_set      an "always" answer (refId = rule key)
//   time.mac_rule_stopped  the answer no longer logs itself (refId = rule key)
//   time.mac_auto_day      a finished day the rules went through (refId = day)
//   time.mac_auto_logged   one stretch a rule logged (refId = time entry id)
//   time.mac_auto_undone   that entry was taken back (refId = time entry id)
// Rules: src/lib/mac-memory.ts.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { foldMacRules, ruleKey, type MacRule } from "@/lib/mac-memory";
import { listEventsOfTypeSince, listEventsOfTypes, recordEvent } from "@/lib/services/events";

const RULE_SET = "time.mac_rule_set";
const RULE_STOPPED = "time.mac_rule_stopped";
const AUTO_DAY = "time.mac_auto_day";
const AUTO_LOGGED = "time.mac_auto_logged";
const AUTO_UNDONE = "time.mac_auto_undone";

/** Answers that log themselves, oldest first. Never throws. */
export async function listMacRules(userId: string): Promise<MacRule[]> {
  requireCan(userId, "time", "read");
  try {
    const events = await listEventsOfTypes(userId, [RULE_SET, RULE_STOPPED]);
    return foldMacRules(events.map((event) => ({ refId: event.refId, meta: event.meta, at: event.at, stopped: event.type === RULE_STOPPED })));
  } catch (error) {
    console.error("[mac-memory] rules read failed", error);
    return [];
  }
}

export async function setMacRule(userId: string, rule: Omit<MacRule, "key" | "setAt">): Promise<void> {
  requireCan(userId, "time", "write");
  await recordEvent({ userId, tool: "time", type: RULE_SET, refId: ruleKey(rule), meta: { ...rule } });
}

export async function stopMacRule(userId: string, key: string): Promise<void> {
  requireCan(userId, "time", "write");
  await recordEvent({ userId, tool: "time", type: RULE_STOPPED, refId: key });
}

/** Days since `since` the rules already went through ("YYYY-MM-DD"). Throws: guessing here would log a day twice. */
export async function listMacAutoDays(userId: string, since: Date): Promise<Set<string>> {
  requireCan(userId, "time", "read");
  const events = await listEventsOfTypeSince(userId, AUTO_DAY, since, { limit: 100 });
  return new Set(events.flatMap((event) => (event.refId ? [event.refId] : [])));
}

export async function markMacAutoDay(userId: string, day: string): Promise<void> {
  requireCan(userId, "time", "write");
  await recordEvent({ userId, tool: "time", type: AUTO_DAY, refId: day });
}

export type MacAutoLog = { entryId: string; label: string; scope: string; start: Date; end: Date };

export async function recordMacAutoLog(userId: string, log: MacAutoLog): Promise<void> {
  requireCan(userId, "time", "write");
  await recordEvent({
    userId,
    tool: "time",
    type: AUTO_LOGGED,
    refId: log.entryId,
    meta: { label: log.label, scope: log.scope, start: log.start.toISOString(), end: log.end.toISOString() },
  });
}

export async function recordMacAutoUndone(userId: string, entryId: string): Promise<void> {
  requireCan(userId, "time", "write");
  await recordEvent({ userId, tool: "time", type: AUTO_UNDONE, refId: entryId });
}

/** What rules logged since `since` and nobody took back, newest first. Never throws. */
export async function listMacAutoLogs(userId: string, since: Date): Promise<MacAutoLog[]> {
  requireCan(userId, "time", "read");
  try {
    const [logged, undone] = await Promise.all([
      listEventsOfTypeSince(userId, AUTO_LOGGED, since, { limit: 100 }),
      listEventsOfTypeSince(userId, AUTO_UNDONE, since, { limit: 100 }),
    ]);
    const gone = new Set(undone.map((event) => event.refId));
    return logged.flatMap((event) => {
      const m = (event.meta ?? {}) as Record<string, unknown>;
      const start = new Date(String(m.start ?? ""));
      const end = new Date(String(m.end ?? ""));
      if (!event.refId || gone.has(event.refId) || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
      return [{ entryId: event.refId, label: String(m.label ?? "Time"), scope: String(m.scope ?? "On the Mac"), start, end }];
    });
  } catch (error) {
    console.error("[mac-memory] log read failed", error);
    return [];
  }
}
