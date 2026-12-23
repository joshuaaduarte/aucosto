// The hours budget for one week, for agents: each goal's hours against its
// weekly budget, what counted, and tracked time that counted toward nothing.
// GET /api/assistant/goals?date=YYYY-MM-DD (any day of the week; default today).
// Set goals with the set_goals action.

import { NextResponse } from "next/server";
import { resolveAssistantAuth } from "@/lib/assistant-auth";
import { budgetHeadline } from "@/lib/life-budget";
import { loadBudgetWeek } from "@/lib/life-budget-data";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authed = await resolveAssistantAuth(req);
  if (!authed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const asked = new URL(req.url).searchParams.get("date");
  const day = asked ? new Date(`${asked}T12:00:00`) : new Date();
  if ((asked && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) || Number.isNaN(day.getTime())) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  const { week, plans } = await loadBudgetWeek(authed.userId, day);
  return NextResponse.json({
    set: plans.length > 0,
    headline: week ? budgetHeadline(week) : null,
    week,
    goals: plans[0] ?? null,
  });
}
