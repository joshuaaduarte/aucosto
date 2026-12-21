// The day strip's loader: tracked time, the phone's stops, watched phone
// apps, and what the Mac job reports (Mac app time, the sleep estimate),
// folded by src/lib/day-ledger.ts. Composes services only (no prisma).
// Cosmetic: never throws.

import "server-only";
import { buildDayLedger, wakingStart, type DayLedger, type LedgerSource } from "@/lib/day-ledger";
import { loadDayRecap } from "@/lib/day-recap";
import type { AppUseSession } from "@/lib/app-usage";
import { estimateSleep, macAppNames, macBlocks, type DeviceActivity, type MacBlock, type SleepEstimate } from "@/lib/device-activity";
import { getDeviceActivitySince } from "@/lib/services/device-activity";
import { listPhoneSessionsSince } from "@/lib/services/phone";
import { listRhythmSessionsBetween, type RhythmSessionRecord } from "@/lib/services/rhythms";
import { listEntriesBetween } from "@/lib/services/time";

const HOUR = 3_600_000;

export type DayLedgerView = {
  ledger: DayLedger;
  /** Last night from device use alone; null when Health or a check-in has it, or the devices don't. */
  sleepEstimate: SleepEstimate | null;
  /** Sittings at the Mac today, for naming a draft ("Claude 1h 40m, Chrome 30m"). */
  mac: MacBlock[];
  /** The Mac job has ever sent device activity. */
  devicesReporting: boolean;
};

/** Last night's sleep from device use, for callers that only need that. Never throws. */
export async function loadSleepEstimate(userId: string, now: Date = new Date()): Promise<SleepEstimate | null> {
  try {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const activity = await getDeviceActivitySince(userId, new Date(dayStart.getTime() - 8 * HOUR));
    return estimateSleep({ active: activity.active, coveredThrough: coveredThrough(activity), morning: now });
  } catch (error) {
    console.error("[day-ledger] sleep estimate failed", error);
    return null;
  }
}

/** Sleep needs the phone's report; the Mac alone says nothing about a night. */
function coveredThrough(activity: { phoneThrough: number | null; macThrough: number | null }): number | null {
  return activity.phoneThrough;
}

/** Phone, device and sleep reads that several days can share. */
type SharedReads = { phone: AppUseSession[]; activity: DeviceActivity; rhythms: RhythmSessionRecord[] };

async function readShared(userId: string, since: Date, to: Date, now: Date): Promise<SharedReads> {
  const [phone, activity, rhythms] = await Promise.all([
    listPhoneSessionsSince(userId, since, now),
    getDeviceActivitySince(userId, since),
    listRhythmSessionsBetween(userId, { from: since, to }),
  ]);
  return { phone, activity, rhythms };
}

/**
 * The strips of several days, in the order given. The span's phone, device and
 * sleep rows are read once, not once per day.
 */
export async function loadDayLedgers(
  userId: string,
  days: Date[],
  now: Date = new Date(),
): Promise<Array<DayLedgerView | null>> {
  if (days.length === 0) return [];
  const times = days.map((day) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime());
  const last = new Date(Math.max(...times));
  const shared = readShared(
    userId,
    new Date(Math.min(...times) - 8 * HOUR),
    new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1),
    now,
  );
  return Promise.all(days.map((day) => loadDayLedger(userId, day, now, shared)));
}

/**
 * The share accounted for on each of these local days (YYYY-MM-DD). Days
 * nothing is known about are left out.
 */
export async function loadAccountedPct(userId: string, dayKeys: string[], now: Date = new Date()): Promise<Map<string, number>> {
  const days = dayKeys.map((key) => {
    const [y, m, d] = key.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d);
  });
  const views = await loadDayLedgers(userId, days, now);
  return new Map(
    dayKeys.flatMap((key, i) => {
      const ledger = views[i]?.ledger;
      return ledger && ledger.awakeMinutes > 0 ? [[key, ledger.accountedPct] as const] : [];
    }),
  );
}

export async function loadDayLedger(
  userId: string,
  day: Date,
  now: Date = new Date(),
  shared?: Promise<SharedReads>,
): Promise<DayLedgerView | null> {
  try {
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const isToday = now >= dayStart && now < dayEnd;
    const until = isToday ? now : dayEnd;
    const since = new Date(dayStart.getTime() - 8 * HOUR);
    const [entries, recap, reads] = await Promise.all([
      listEntriesBetween(userId, { from: dayStart, to: dayEnd }),
      loadDayRecap({ userId, financeUserId: null }, day, now).catch(() => null),
      shared ?? readShared(userId, since, dayEnd, now),
    ]);
    const { activity } = reads;
    // Shared reads span several days: keep what touches this one.
    const near = (from: Date, to: Date | null) => from < dayEnd && (to ?? now) > since;
    const phone = reads.phone.filter((session) => near(session.start, session.end));
    const rhythms = reads.rhythms.filter((session) => near(session.startedAt, session.endedAt));

    const sources: LedgerSource[] = [];
    for (const entry of entries) {
      sources.push({
        kind: "tracked",
        label: entry.label,
        category: entry.category ?? null,
        start: entry.startedAt,
        end: entry.endedAt ?? now,
      });
    }
    const mac = macBlocks(activity.mac, dayStart, until);
    for (const block of mac) sources.push({ kind: "mac", label: `On the Mac: ${macAppNames(block, 2)}`, start: block.start, end: block.end });
    for (const stop of recap?.stops ?? []) {
      if (stop.status === "home" || stop.status === "skipped") continue;
      sources.push({ kind: "place", label: stop.as ?? stop.guess.activity?.label ?? stop.title, start: stop.arrivedAt, end: stop.endsAt ?? now });
    }
    for (const session of phone) sources.push({ kind: "phone", label: session.app, start: session.start, end: session.end });

    // The night: a logged sleep session wins; else the devices' quiet stretch.
    const loggedSleep = rhythms
      .filter((session) => session.type === "sleep" && session.endedAt && session.endedAt >= dayStart && session.endedAt < dayEnd)
      .sort((a, b) => b.endedAt!.getTime() - a.endedAt!.getTime())[0];
    const wakeRow = rhythms.find((session) => session.type === "wakeup" && session.startedAt >= dayStart && session.wakeTime);
    const wake = (() => {
      const [h, m] = (wakeRow?.wakeTime ?? "").split(":").map(Number);
      if (h === undefined || m === undefined || !Number.isFinite(h) || !Number.isFinite(m)) return null;
      return new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), h, m);
    })();
    // A quiet phone isn't sleep while you were logging a walk or an hour of
    // work: anything tracked from 4 AM on counts as awake. (A timer left
    // running from last night starts earlier, so it can't undo the night.)
    const awake = entries
      .filter((entry) => entry.startedAt.getTime() >= dayStart.getTime() + 4 * HOUR && !/sleep|nap/i.test(`${entry.category ?? ""} ${entry.label}`))
      .map((entry) => ({ start: entry.startedAt.getTime(), end: (entry.endedAt ?? now).getTime() }));
    const sleepEstimate =
      loggedSleep || wake
        ? null
        : estimateSleep({
            active: [...activity.active, ...awake].sort((a, b) => a.start - b.start),
            coveredThrough: coveredThrough(activity),
            morning: dayStart,
          });
    // Tonight's sleep already begun (a past day, or late evening) ends the waking day.
    const bedtime = rhythms
      .filter((session) => session.type === "sleep" && session.startedAt >= new Date(dayStart.getTime() + 16 * HOUR) && session.startedAt < dayEnd)
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())[0]?.startedAt;

    const from = wakingStart({
      dayStart,
      wake,
      sleepEnd: loggedSleep?.endedAt ?? sleepEstimate?.end ?? null,
      // Trailing sleep-time phone use from before the estimate's end is last night.
      sources,
    });
    if (!from) return null;
    const to = new Date(Math.max(from.getTime(), Math.min(until.getTime(), bedtime?.getTime() ?? Infinity)));
    return {
      ledger: buildDayLedger({ from, to, sources }),
      sleepEstimate,
      mac,
      devicesReporting: activity.phoneThrough !== null || activity.macThrough !== null,
    };
  } catch (error) {
    console.error("[day-ledger] load failed", error);
    return null;
  }
}
