// Apple Health from the iPhone app (docs/ios-app.md). The app reads HealthKit
// on the phone and posts the last few days here with the signed-in person's
// session cookie, so each person's data lands on their own account (unlike
// the Shortcut route next door, which uses a shared token and always writes
// to the owner).
//
// Body: { sleep: [{ start, end, stage? }], workouts: [{ start, end, type,
// energyKcal?, distanceMeters? }], mindful: [{ start, end }], and day totals
// [{ date: "YYYY-MM-DD", value }] for steps, exerciseMinutes and (once allowed
// on the Health page) activeCalories, restingCalories, distanceMeters,
// flights, restingHeartRate, respiratoryRate, hrvMs, weightKg, foodCalories,
// waterMl }. Rules:
// src/lib/health-sync.ts; writes: src/lib/health-confirmations.ts.

import { NextResponse } from "next/server";
import { z } from "zod";
import { applyAppHealthSync } from "@/lib/health-confirmations";
import { EXTRA_DAY_MEASURES, type ExtraDayMeasure } from "@/lib/health-sync";
import { getViewerContext } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const iso = z.string().datetime({ offset: true });
const interval = z.object({ start: iso, end: iso });
const dayTotal = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().min(0).max(1_000_000),
});

// The Health page's first fill sends 30 days, so lists are sized for ~35.
const dayTotals = z.array(dayTotal).max(40).default([]);
const optionalNumber = z.number().min(0).max(1_000_000).nullish();

const bodySchema = z.object({
  sleep: z
    .array(interval.extend({ stage: z.enum(["deep", "rem", "core", "asleep"]).optional() }))
    .max(6000)
    .default([]),
  workouts: z
    .array(
      interval.extend({
        type: z.string().max(60),
        energyKcal: optionalNumber,
        distanceMeters: optionalNumber,
      }),
    )
    .max(300)
    .default([]),
  mindful: z.array(interval).max(600).default([]),
  steps: dayTotals,
  exerciseMinutes: dayTotals,
  ...(Object.fromEntries(EXTRA_DAY_MEASURES.map((measure) => [measure, dayTotals])) as Record<
    ExtraDayMeasure,
    typeof dayTotals
  >),
});

export async function POST(request: Request) {
  const viewer = await getViewerContext();
  if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  // Habits and sleep are personal tools; a household partner doesn't have them.
  if (viewer.role === "partner") {
    return NextResponse.json({ error: "Apple Health sync is for personal tools." }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const toInterval = (item: { start: string; end: string }) => ({
    start: new Date(item.start),
    end: new Date(item.end),
  });
  const extras = Object.fromEntries(
    EXTRA_DAY_MEASURES.map((measure) => [measure, parsed.data[measure]]),
  ) as Record<ExtraDayMeasure, Array<{ date: string; value: number }>>;
  const result = await applyAppHealthSync(viewer.effectiveUserId, {
    sleep: parsed.data.sleep.map((item) => ({ ...toInterval(item), stage: item.stage })),
    workouts: parsed.data.workouts.map((item) => ({
      ...toInterval(item),
      type: item.type,
      energyKcal: item.energyKcal ?? null,
      distanceMeters: item.distanceMeters ?? null,
    })),
    mindful: parsed.data.mindful.map(toInterval),
    steps: parsed.data.steps,
    exerciseMinutes: parsed.data.exerciseMinutes,
    ...extras,
  });
  return NextResponse.json({ ok: true, ...result });
}
