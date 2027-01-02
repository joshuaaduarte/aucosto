// Gathers what "Right now" needs and ranks the open tasks for this moment
// (rules in src/lib/task-moment.ts, areas in src/lib/task-areas.ts). Composes
// services only; nothing is written. Used by Today, the Do List, the Do
// widget, Time and GET /api/assistant/right-now. Never throws.

import "server-only";
import { findDurationStat } from "@/lib/learned-durations";
import { isHomePlace } from "@/lib/location-visits";
import type { SavedPlaceRecord } from "@/lib/places-sync";
import { memoPerRequest } from "@/lib/request-memo";
import { listCalendarItems } from "@/lib/services/calendar";
import { listSuggestedDoItems, type DoItemSummary } from "@/lib/services/do";
import { getCurrentPlace } from "@/lib/services/location";
import { listSavedPlaces } from "@/lib/services/places";
import { listRestDays } from "@/lib/services/streaks";
import { getLearnedDurations } from "@/lib/services/time-durations";
import { isAway } from "@/lib/services/trips";
import { loadAreaTest } from "@/lib/services/work-hours";
import { getWorkNames } from "@/lib/services/work";
import { localDayKey } from "@/lib/do-dates";
import type { TaskArea } from "@/lib/task-areas";
import {
  blockMode,
  isWindDown,
  momentLine,
  placeKind,
  rankForMoment,
  taskNeed,
  waitReason,
  waitingLine,
  type Moment,
  type MomentBlock,
  type MomentTask,
} from "@/lib/task-moment";
import { getWeather } from "@/lib/weather-data";

export type RightNowPick = { item: DoItemSummary; area: TaskArea; why: string };

export type RightNow = {
  picks: RightNowPick[];
  /** "At Home · 58° and dry · 45 min until Dinner" ("" with nothing known). */
  line: string;
  /** "Waiting: 4 for work hours, 2 for daylight". */
  waiting: string | null;
  /** The plan has something else on: tasks only show when due. */
  busy: boolean;
  windDown: boolean;
};

const EMPTY: RightNow = { picks: [], line: "", waiting: null, busy: false, windDown: false };

/** The saved place he's at, and what sort of place it is. */
function findPlace(name: string | undefined, places: SavedPlaceRecord[], employers: readonly string[]) {
  const key = name?.trim().toLowerCase();
  if (!name || !key) return { saved: undefined, place: null };
  const saved = places.find((row) => row.name.toLowerCase() === key);
  const startsLabel = saved?.startsLabel ?? null;
  return { saved, place: { name, startsLabel, kind: placeKind({ name, startsLabel }, employers) } };
}

function toMomentTask(item: DoItemSummary, area: TaskArea, usualMinutes: number | null, plannedLater: boolean): MomentTask {
  return {
    id: item.id,
    title: item.title,
    area,
    projectName: item.projectName,
    lane: item.effectiveLane,
    status: item.status,
    dueOn: item.dueOn,
    minutes: item.estimatedMinutes ?? usualMinutes,
    plannedLater,
  };
}

async function loadRightNowUncached(userId: string, now: Date, limit: number): Promise<RightNow> {
  try {
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const [items, areaOf, current, places, names, events, durations, restDays, away] = await Promise.all([
      listSuggestedDoItems(userId, { limit: 1000, now }),
      loadAreaTest(userId),
      getCurrentPlace(userId),
      listSavedPlaces(userId),
      getWorkNames(userId),
      listCalendarItems(userId, { from: dayStart, to: dayEnd }).catch(() => []),
      getLearnedDurations(userId, now),
      listRestDays(userId, now),
      isAway(userId, now).catch(() => false),
    ]);

    const blocks = events
      .filter((event) => !event.allDay && event.status !== "cancelled" && event.status !== "done" && event.endsAt > now)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((event): MomentBlock => {
        const area = /^work\b/i.test(event.title) ? "work" : areaOf({ id: "", title: event.title });
        return {
          title: event.title,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          taskId: event.sourceTool === "do" ? event.sourceRefId : null,
          area: area === "work" || area === "dash" ? area : null,
        };
      });
    // The one that started last is the one you're in.
    const block = blocks.filter((row) => row.startsAt <= now).at(-1) ?? null;
    const nextBlock = blocks.find((row) => row.startsAt > now) ?? null;
    const later = new Set(blocks.filter((row) => row.startsAt > now).map((row) => row.taskId));

    const { saved, place } = findPlace(current?.place, places, names.workspaces);
    const byId = new Map(items.map((item) => [item.id, item]));
    const tasks = items.map((item) =>
      toMomentTask(
        item,
        areaOf(item),
        findDurationStat(durations, item.title)?.usualMinutes ?? null,
        later.has(item.id),
      ),
    );

    // The forecast is only worth asking for when something is done outside.
    // Away from home with no known spot, home's weather would be wrong.
    const spot = saved ?? (away ? undefined : places.find((row) => isHomePlace(row.name)));
    const outside = tasks.some((task) => task.lane !== "someday" && taskNeed(task) === "outdoors");
    const weather = spot && outside && !isWindDown(now) ? await getWeather(spot, now) : null;

    const moment: Moment = {
      now,
      place,
      weather,
      dayOff: away || restDays.has(localDayKey(now)),
      away,
      block,
      nextBlock,
    };
    const { picks, waiting } = rankForMoment(tasks, moment, limit);
    return {
      picks: picks.flatMap((pick) => {
        const item = byId.get(pick.id);
        return item ? [{ item, area: pick.area, why: pick.why }] : [];
      }),
      line: momentLine(moment),
      waiting: waitingLine(waiting),
      busy: blockMode(block) === "busy",
      windDown: isWindDown(now),
    };
  } catch (error) {
    console.error("[right-now] load failed", error);
    return EMPTY;
  }
}

const loadMemo = memoPerRequest("loadRightNow", loadRightNowUncached);

/** The tasks that fit this moment. One computation per page load. */
export function loadRightNow(userId: string, now: Date, limit = 3): Promise<RightNow> {
  return loadMemo(userId, now, limit);
}

/**
 * Can this task be done here, at this hour? Place and clock only (no plan, no
 * forecast), for the pause screen, which has to open fast. Never throws.
 */
export async function loadDoableTest(userId: string, now: Date): Promise<(item: DoItemSummary) => boolean> {
  try {
    const [areaOf, current, places, names, restDays, away] = await Promise.all([
      loadAreaTest(userId),
      getCurrentPlace(userId),
      listSavedPlaces(userId),
      getWorkNames(userId),
      listRestDays(userId, now),
      isAway(userId, now),
    ]);
    const moment: Moment = {
      now,
      place: findPlace(current?.place, places, names.workspaces).place,
      weather: null,
      dayOff: away || restDays.has(localDayKey(now)),
      away,
      block: null,
      nextBlock: null,
    };
    return (item) => waitReason(toMomentTask(item, areaOf(item), null, false), moment) === null;
  } catch (error) {
    console.error("[right-now] doable test failed", error);
    return () => true;
  }
}
