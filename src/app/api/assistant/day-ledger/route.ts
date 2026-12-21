// One day as a strip, for agents: how much of the waking day is accounted
// for, what devices saw that nothing tracked covers, and the unknown gaps
// (so an evening wrap-up can ask about the three biggest gaps instead of the
// whole day). Times and labels only; no coordinates. Read-only.
// GET /api/assistant/day-ledger?date=YYYY-MM-DD (default today).

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { loadDayLedger } from "@/lib/day-ledger-data";
import { evidenceFor } from "@/lib/project-evidence";
import { loadDayEvidence } from "@/lib/project-evidence-data";
import { ledgerHeadline, type LedgerSegment } from "@/lib/day-ledger";

export const dynamic = "force-dynamic";

const row = (segment: LedgerSegment) => ({
  kind: segment.kind,
  label: segment.label,
  start: segment.start.toISOString(),
  end: segment.end.toISOString(),
  minutes: segment.minutes,
});

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const asked = new URL(req.url).searchParams.get("date");
  const day = asked ? new Date(`${asked}T12:00:00`) : new Date();
  if ((asked && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) || Number.isNaN(day.getTime())) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  const [view, evidence] = await Promise.all([
    loadDayLedger(authed.userId, day),
    loadDayEvidence(authed.userId, dayStart, dayEnd),
  ]);
  // What the plan, finished tasks or project tools say it was (a guess to ask about, never a fact).
  const guessed = (segment: LedgerSegment) => ({
    ...row(segment),
    maybe: segment.kind === "place" ? [] : evidenceFor(segment, evidence).map(({ label, why }) => ({ label, why })),
  });
  const date = day.toLocaleDateString("en-CA");
  if (!view) return NextResponse.json({ date, known: false });
  const { ledger, sleepEstimate } = view;
  return NextResponse.json({
    date,
    known: true,
    headline: ledgerHeadline(ledger, date === new Date().toLocaleDateString("en-CA") ? "today" : "the day"),
    awakeFrom: ledger.from.toISOString(),
    awakeTo: ledger.to.toISOString(),
    awakeMinutes: ledger.awakeMinutes,
    accountedPct: ledger.accountedPct,
    trackedPct: ledger.trackedPct,
    minutes: ledger.minutes,
    sleepEstimate: sleepEstimate
      ? {
          start: sleepEstimate.start.toISOString(),
          end: sleepEstimate.end.toISOString(),
          asleepMinutes: sleepEstimate.asleepMinutes,
          wakeUps: sleepEstimate.wakeUps,
          source: "device_quiet_estimate",
        }
      : null,
    drafts: ledger.drafts.map(guessed),
    gaps: ledger.gaps.map(guessed),
    segments: ledger.segments.map(row),
  });
}
