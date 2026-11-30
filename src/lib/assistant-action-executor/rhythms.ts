// Assistant action executor — wake time and sleep ("I woke at 6:40",
// "slept 10:30 to 6:15"). Delegates to the rhythms service, the same rows the
// hub's morning card writes.

import "server-only";
import { logRhythmSession, startMorning } from "@/lib/services/rhythms";
import { LogSleepInput, LogWakeTimeInput } from "./schemas";
import { err, fmtClock, fmtMinutes, parseLocalDateTimeStrict, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

export async function previewLogWakeTime(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogWakeTimeInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  return {
    ok: true,
    previewText: `Log today's wake time: ${parsed.data.wakeTime}`,
    normalizedInput: { wakeTime: parsed.data.wakeTime },
    warnings: [],
  };
}

export async function executeLogWakeTime(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  await startMorning(userId, String(n.wakeTime));
  return {
    ok: true,
    recordId: null,
    recordType: "RhythmSession",
    summary: `Logged wake time ${n.wakeTime}`,
  };
}

export async function previewLogSleep(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = LogSleepInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const { bedDate, bedTime, wakeDate, wakeTime } = parsed.data;
  const start = parseLocalDateTimeStrict(bedDate, bedTime);
  if (!start.ok) return err(start.error);
  const end = parseLocalDateTimeStrict(wakeDate, wakeTime);
  if (!end.ok) return err(end.error);
  const minutes = Math.round((end.date.getTime() - start.date.getTime()) / 60000);
  if (minutes <= 0) return err("Wake time must be after bedtime — check bedDate and wakeDate");
  if (minutes > 20 * 60) return err("That is more than 20 hours of sleep — check the dates");
  if (end.date.getTime() > Date.now() + 5 * 60000) return err("Wake time is in the future");
  return {
    ok: true,
    previewText: `Log sleep: ${fmtClock(start.date)} to ${fmtClock(end.date)} (${fmtMinutes(minutes)})`,
    normalizedInput: {
      startedAtIso: start.date.toISOString(),
      endedAtIso: end.date.toISOString(),
      minutes,
    },
    warnings: [],
  };
}

export async function executeLogSleep(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const session = await logRhythmSession(
    userId,
    "sleep",
    new Date(String(n.startedAtIso)),
    new Date(String(n.endedAtIso)),
  );
  return {
    ok: true,
    recordId: session?.id ?? null,
    recordType: "RhythmSession",
    summary: `Logged sleep (${fmtMinutes(Number(n.minutes))})`,
  };
}
