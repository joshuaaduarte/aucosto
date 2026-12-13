// The pause before a watched app opens (the one sec approach). The iPhone app
// lands here when a Shortcuts "Instagram is opened" automation runs and the
// server says pause (src/lib/phone-nudges.ts). Facts, a 5-second wait, and
// an easy way out; "Open anyway" grants a 15-minute pass.

import { redirect } from "next/navigation";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { appLink, fmtMinutes, opensByApp, usualPhrase, usualMinutesByNow } from "@/lib/phone-nudges";
import { appUseSessions, appUseTotals, normalizeAppName } from "@/lib/app-usage";
import { listAppUseSince } from "@/lib/services/phone";
import { listCalendarItems } from "@/lib/services/calendar";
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
  const since = new Date(todayStart);
  since.setDate(since.getDate() - 8);

  const [records, items] = await Promise.all([
    listAppUseSince(userId, since),
    listCalendarItems(userId, { from: now, to: new Date(now.getTime() + 60_000) }).catch(() => []),
  ]);
  const sessions = appUseSessions(records, now);
  const key = app.toLowerCase();
  const minutes = appUseTotals(sessions, todayStart, now).find((t) => t.app.toLowerCase() === key)?.minutes ?? 0;
  const opens = opensByApp(sessions, todayStart, now).get(key) ?? 0;
  const usual = usualMinutesByNow({
    sessions,
    app,
    todayStart,
    now,
    firstSignalAt: records[records.length - 1]?.at ?? null,
  });
  const usualText = usualPhrase(minutes, usual);
  const planned = items.find((item) => !item.allDay && item.startsAt <= now && item.endsAt > now)?.title ?? null;

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-6 px-2 py-10 text-center">
      <p className="text-[0.8125rem] uppercase tracking-wide" style={{ color: "var(--text-faint)" }}>
        Before you open {app}
      </p>
      <div className="space-y-2">
        <p className="text-[2.25rem] font-semibold leading-tight tabular" style={{ color: "var(--text)" }}>
          {fmtMinutes(minutes)} today
        </p>
        <p className="text-[0.9375rem]" style={{ color: "var(--text-muted)" }}>
          {opens > 0 ? `Opened ${opens}× so far` : "First time today"}
          {usualText ? ` · ${usualText}` : ""}
        </p>
        {planned ? (
          <p className="text-[0.9375rem]" style={{ color: "var(--text)" }}>
            Planned now: <span className="font-semibold">{planned}</span>
          </p>
        ) : null}
      </div>
      <PauseChoice app={app} link={appLink(app)} />
    </div>
  );
}
