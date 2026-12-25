// Stops the iPhone noticed, for the day recap (/app/day). Event log only:
// `location.stop_seen` (refId = stopId, newest per stop wins) holds the spot
// and the businesses near it; your answers are `location.stop_confirmed` /
// `stop_skipped` / `stop_undone` on the same refId.
//
// Privacy: exact spots are deleted after KEEP_DAYS unless you confirmed the
// stop (then the answer keeps its spot, which is how Aucosto knows the place
// next time). eraseStops deletes all of it. Coordinates never go to the
// assistant snapshot or agent reads.

import "server-only";
import { memoPerRequest } from "@/lib/request-memo";
import { requireCan } from "@/lib/auth/can";
import { isValidPoint } from "@/lib/places-map";
import { stopId, type RawStop, type StopAnswer, type StopCandidate, type StopMemory } from "@/lib/day-stops";
import { deleteEventsOfTypes, findLatestEvent, listEventsFromRef, listEventsOfTypeSince, listEventsOfTypes, pruneEventsBeforeRef, recordEvent } from "@/lib/services/events";

export const STOP_SEEN = "location.stop_seen";
export const STOP_CONFIRMED = "location.stop_confirmed";
export const STOP_SKIPPED = "location.stop_skipped";
export const STOP_UNDONE = "location.stop_undone";
export const STOP_SAVE_DECLINED = "location.stop_save_declined";
export const STOPS_ERASED = "location.stops_erased";
/** Marker: the newest finished day whose sure stops were logged automatically. */
export const STOPS_AUTO_LOGGED = "location.stops_auto_logged";

export const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type SeenMeta = {
  latitude: number;
  longitude: number;
  arrivedAt: string;
  departedAt: string | null;
  area: string | null;
  nearby: Array<{ name: string; category: string | null; meters: number }>;
};

function readStop(id: string, meta: unknown): RawStop | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Partial<SeenMeta>;
  const spot = { latitude: Number(m.latitude), longitude: Number(m.longitude) };
  const arrivedAt = new Date(m.arrivedAt ?? "");
  if (!isValidPoint(spot) || Number.isNaN(arrivedAt.getTime())) return null;
  const departedAt = m.departedAt ? new Date(m.departedAt) : null;
  return {
    id,
    ...spot,
    arrivedAt,
    departedAt: departedAt && !Number.isNaN(departedAt.getTime()) ? departedAt : null,
    area: typeof m.area === "string" && m.area ? m.area : null,
    candidates: (Array.isArray(m.nearby) ? m.nearby : []).filter(
      (item): item is StopCandidate => Boolean(item) && typeof item.name === "string" && Number.isFinite(item.meters),
    ),
  };
}

/** Stops that arrived since `since`, newest report per stop. Never throws. */
async function listStopsUncached(userId: string, since: Date): Promise<RawStop[]> {
  requireCan(userId, "location", "read");
  try {
    const rows = await listEventsFromRef(userId, [STOP_SEEN], stopId(since));
    const byId = new Map<string, RawStop>();
    for (const row of rows) {
      const stop = row.refId ? readStop(row.refId, row.meta) : null;
      if (stop) byId.set(stop.id, stop);
    }
    return [...byId.values()];
  } catch (error) {
    console.error("[stops] read failed", error);
    return [];
  }
}

export const listStops = memoPerRequest("listStops", listStopsUncached);

/**
 * Takes what the phone sent, writing only what's news (a new stop, a
 * departure, names for a stop that had none), and drops old exact spots.
 * Returns how many stops changed.
 */
export async function recordPhoneStops(userId: string, stops: Array<Omit<RawStop, "id">>, now: Date = new Date()): Promise<number> {
  requireCan(userId, "location", "write");
  const oldest = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
  // The phone resends recent days: what you erased must not come back.
  const erasedAt = (await findLatestEvent(userId, STOPS_ERASED))?.at;
  const usable = stops.filter(
    (stop) => isValidPoint(stop) && stop.arrivedAt >= oldest && stop.arrivedAt <= now && (!erasedAt || stop.arrivedAt > erasedAt),
  );
  if (usable.length === 0) return 0;
  await deleteEventsOfTypes(userId, [STOP_SEEN], { beforeRef: stopId(oldest) });
  const known = new Map((await listStops(userId, oldest)).map((stop) => [stop.id, stop]));
  let changed = 0;
  for (const stop of usable) {
    const id = stopId(stop.arrivedAt);
    const prior = known.get(id);
    const news =
      !prior ||
      (stop.departedAt !== null && stop.departedAt.getTime() !== prior.departedAt?.getTime()) ||
      (stop.candidates.length > 0 && prior.candidates.length === 0) ||
      (stop.area !== null && prior.area === null);
    if (!news) continue;
    const next: RawStop = {
      ...stop,
      id,
      departedAt: stop.departedAt ?? prior?.departedAt ?? null,
      area: stop.area ?? prior?.area ?? null,
      candidates: stop.candidates.length > 0 ? stop.candidates : (prior?.candidates ?? []),
    };
    // One row per stop: the older report is a less complete copy.
    if (prior) await deleteEventsOfTypes(userId, [STOP_SEEN], { refIds: [id] });
    const meta: SeenMeta = {
      latitude: next.latitude,
      longitude: next.longitude,
      arrivedAt: next.arrivedAt.toISOString(),
      departedAt: next.departedAt?.toISOString() ?? null,
      area: next.area,
      nearby: next.candidates,
    };
    await recordEvent({ userId, tool: "location", type: STOP_SEEN, refId: id, meta });
    known.set(id, next);
    changed += 1;
  }
  return changed;
}

/** Daily (cron): exact spots go after 30 days even when the phone has stopped sending. */
export async function pruneOldStops(now: Date): Promise<number> {
  return pruneEventsBeforeRef(STOP_SEEN, stopId(new Date(now.getTime() - KEEP_DAYS * DAY_MS)));
}

export type StopHistory = {
  answers: Map<string, StopAnswer>;
  memory: StopMemory[];
  /** Place names (lower case) you said not to save. */
  declined: Set<string>;
};

/** Every answer you've given (newest per stop), and what they teach. Never throws. */
async function readStopHistoryUncached(userId: string): Promise<StopHistory> {
  requireCan(userId, "location", "read");
  const answers = new Map<string, StopAnswer>();
  const memory = new Map<string, StopMemory>();
  const declined = new Set<string>();
  try {
    const rows = await listEventsOfTypes(userId, [STOP_CONFIRMED, STOP_SKIPPED, STOP_UNDONE, STOP_SAVE_DECLINED], { limit: 10_000 });
    for (const row of rows) {
      if (!row.refId) continue;
      if (row.type === STOP_SAVE_DECLINED) {
        declined.add(row.refId);
        continue;
      }
      answers.delete(row.refId);
      memory.delete(row.refId);
      if (row.type === STOP_SKIPPED) answers.set(row.refId, { kind: "skipped" });
      if (row.type !== STOP_CONFIRMED) continue;
      const m = (row.meta ?? {}) as Record<string, unknown>;
      const name = typeof m.name === "string" ? m.name : "";
      const label = typeof m.label === "string" ? m.label : name;
      if (!name) continue;
      const category = typeof m.category === "string" && m.category ? m.category : null;
      answers.set(row.refId, { kind: "confirmed", name, label, category, entryId: typeof m.entryId === "string" ? m.entryId : null });
      const spot = { latitude: Number(m.latitude), longitude: Number(m.longitude) };
      // Logged by itself from a likely guess: not your answer, so it teaches nothing.
      if (m.unsure === true) continue;
      if (isValidPoint(spot)) memory.set(row.refId, { ...spot, name, label, category, at: row.at });
    }
  } catch (error) {
    console.error("[stops] history read failed", error);
  }
  return { answers, memory: [...memory.values()], declined };
}

export const readStopHistory = memoPerRequest("readStopHistory", readStopHistoryUncached);

export async function recordStopConfirmed(
  userId: string,
  stop: RawStop,
  answer: {
    name: string;
    label: string;
    category: string | null;
    entryId: string | null;
    /** Logged without a tap (the day ended with no answer): shown in "Filled in for you". */
    auto?: { start: string; end: string };
    /** Automatic, from a likely rather than a sure guess: not remembered for the spot. */
    unsure?: boolean;
  },
): Promise<void> {
  requireCan(userId, "location", "write");
  await recordEvent({
    userId,
    tool: "location",
    type: STOP_CONFIRMED,
    refId: stop.id,
    meta: { ...answer, latitude: stop.latitude, longitude: stop.longitude },
  });
}

export async function recordStopSkipped(userId: string, id: string): Promise<void> {
  requireCan(userId, "location", "write");
  await recordEvent({ userId, tool: "location", type: STOP_SKIPPED, refId: id });
}

export async function recordStopUndone(userId: string, id: string): Promise<void> {
  requireCan(userId, "location", "write");
  await recordEvent({ userId, tool: "location", type: STOP_UNDONE, refId: id });
}

export async function declineSavingStop(userId: string, name: string): Promise<void> {
  requireCan(userId, "location", "write");
  await recordEvent({ userId, tool: "location", type: STOP_SAVE_DECLINED, refId: name.trim().toLowerCase().slice(0, 100) });
}

/** Deletes every stop and every answer about one. Time entries stay. */
export async function eraseStops(userId: string): Promise<number> {
  requireCan(userId, "location", "write");
  const count = await deleteEventsOfTypes(userId, [STOP_SEEN, STOP_CONFIRMED, STOP_SKIPPED, STOP_UNDONE, STOP_SAVE_DECLINED]);
  await recordEvent({ userId, tool: "location", type: STOPS_ERASED, meta: { count } });
  return count;
}

/** The newest day ("YYYY-MM-DD") already gone through by the automatic log. Never throws. */
export async function readAutoLogDay(userId: string): Promise<string | null> {
  requireCan(userId, "location", "read");
  try {
    const meta = (await findLatestEvent(userId, STOPS_AUTO_LOGGED))?.meta as { day?: unknown } | null | undefined;
    return typeof meta?.day === "string" ? meta.day : null;
  } catch (error) {
    console.error("[stops] auto-log marker read failed", error);
    return null;
  }
}

export async function markAutoLogDay(userId: string, day: string, logged: number): Promise<void> {
  requireCan(userId, "location", "write");
  await recordEvent({ userId, tool: "location", type: STOPS_AUTO_LOGGED, meta: { day, logged } });
}

export type AutoLoggedStop = { id: string; label: string; start: Date; end: Date; entryId: string | null; at: Date };

/** Stops logged without a tap since `since` that still stand (not undone or re-answered). Never throws. */
export async function listAutoLoggedStops(userId: string, since: Date): Promise<AutoLoggedStop[]> {
  requireCan(userId, "location", "read");
  try {
    const rows = await listEventsOfTypeSince(userId, STOP_CONFIRMED, since);
    const auto = rows.flatMap((row) => {
      const m = (row.meta ?? {}) as { label?: unknown; entryId?: unknown; auto?: { start?: unknown; end?: unknown } };
      const start = new Date(String(m.auto?.start ?? ""));
      const end = new Date(String(m.auto?.end ?? ""));
      if (!row.refId || !m.auto || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
      return [{ id: row.refId, label: typeof m.label === "string" ? m.label : "Stop", start, end, entryId: typeof m.entryId === "string" ? m.entryId : null, at: row.at }];
    });
    if (auto.length === 0) return [];
    const { answers } = await readStopHistory(userId);
    return auto
      .filter((item) => {
        const answer = answers.get(item.id);
        return answer?.kind === "confirmed" && answer.entryId === item.entryId;
      })
      .sort((a, b) => b.start.getTime() - a.start.getTime());
  } catch (error) {
    console.error("[stops] auto-logged read failed", error);
    return [];
  }
}
