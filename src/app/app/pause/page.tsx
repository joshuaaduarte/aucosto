// The pause before a watched app opens (the one sec approach). The iPhone app
// lands here when a Shortcuts "Instagram is opened" automation runs and the
// server says pause (src/lib/phone-nudges.ts).
//
// One plain fact, one task that's been waiting with a "Do 5 min instead"
// button, and "Open anyway" after a wait that grows with each open today.
// No guilt copy (see phone-nudges.ts for why).

import { redirect } from "next/navigation";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { appLink, fmtMinutes, pauseWaitSeconds, pickPutOffTask } from "@/lib/phone-nudges";
import { appUseSessions, appUseTotals, normalizeAppName } from "@/lib/app-usage";
import { localDayKey } from "@/lib/do-dates";
import { countPauseOpensSince, listAppUseSince } from "@/lib/services/phone";
import { listDoItems } from "@/lib/services/do";
import { getWorkContextForDoItems, getWorkspaceNamesByProjectId } from "@/lib/services/work";
import { requireViewerContext } from "@/lib/viewer-context";
import { PauseChoice } from "./pause-choice";

export const dynamic = "force-dynamic";

export default async function PausePage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const app = normalizeAppName((await searchParams).app) ?? "this app";
  const userId = context.effectiveUserId;
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const [records, opensToday, tasks, workTasks, workProjects] = await Promise.all([
    listAppUseSince(userId, new Date(todayStart.getTime() - 2 * 3_600_000)),
    countPauseOpensSince(userId, todayStart),
    listDoItems(userId).catch(() => []),
    getWorkContextForDoItems(userId).catch(() => new Map()),
    getWorkspaceNamesByProjectId(userId).catch(() => new Map()),
  ]);
  const key = app.toLowerCase();
  const minutes =
    appUseTotals(appUseSessions(records, now), todayStart, now).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
  // Work = linked to the Work hub, in a work project, or bucketed "work".
  const task = pickPutOffTask(tasks, localDayKey(now), now, {
    isWorkTask: (t) =>
      workTasks.has(t.id) ||
      (t.projectId ? workProjects.has(t.projectId) : false) ||
      t.bucket?.toLowerCase() === "work",
  });

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-7 px-2 py-10 text-center">
      <p className="text-[2rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }} data-testid="pause-fact">
        {minutes > 0 ? `${fmtMinutes(minutes)} on ${app} today` : `First ${app} of the day`}
      </p>
      <PauseChoice app={app} link={appLink(app)} task={task} waitSeconds={pauseWaitSeconds(opensToday)} />
    </div>
  );
}
