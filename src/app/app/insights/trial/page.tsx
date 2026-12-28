// Try one idea for two weeks: the running trial with before and during side by
// side, or the form to start one, then what past ones showed. Rules:
// src/lib/trials.ts.

import { redirect } from "next/navigation";
import { Card, PageHeader, SectionLabel, StatGrid, StatTile } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { localDayKey } from "@/lib/health-trends";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { listProjectPickerOptions } from "@/lib/services/projects";
import { listTrials } from "@/lib/services/trials";
import { DECISION_LABEL, TRIAL_DAYS, TRIAL_MEASURES, formatMeasure, openTrial, trialProgress, type TrialSide } from "@/lib/trials";
import { loadTrialResult } from "@/lib/trials-data";
import { requireViewerContext } from "@/lib/viewer-context";
import { DecideTrial, StartTrial } from "./trial-form";

export const dynamic = "force-dynamic";

export default async function TrialPage() {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const userId = context.effectiveUserId;
  const now = new Date();
  const [trials, projects] = await Promise.all([listTrials(userId), listProjectPickerOptions(userId)]);
  const trial = openTrial(trials);
  const past = trials.filter((row) => row.decision !== null);
  const result = trial ? await loadTrialResult(userId, trial, now) : null;
  const progress = trial ? trialProgress(trial, localDayKey(now)) : null;
  const measure = trial ? TRIAL_MEASURES.find((row) => row.key === trial.measure)! : null;
  const last = past[0];

  const tile = (label: string, side: TrialSide) => (
    <StatTile
      label={label}
      value={side.average === null || !trial ? "–" : formatMeasure(trial.measure, side.average)}
      hint={side.days === 1 ? "1 day" : `${side.days} days`}
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Trials" subtitle="One idea, two weeks, then your own numbers decide." backHref="/app/insights" />

      {trial && progress && measure ? (
        <Card as="section" className="space-y-4" data-testid="trial-open">
          <div>
            <SectionLabel>
              {progress.over ? "Two weeks are up" : progress.day < 1 ? "Starts tomorrow" : `Day ${progress.day} of ${TRIAL_DAYS}`}
            </SectionLabel>
            <p className="mt-1 text-[1.125rem] font-semibold [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
              {trial.idea}
            </p>
            <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
              {measure.label}
              {trial.projectName ? ` on ${trial.projectName}` : ""}
            </p>
          </div>
          {result ? (
            <>
              <StatGrid columns={2} aria-label="Before and during">
                {tile("Before", result.before)}
                {tile(progress.over ? "During" : "So far", result.during)}
              </StatGrid>
              <p className="text-[0.875rem]" style={{ color: "var(--text)" }} data-testid="trial-verdict">
                {progress.over ? result.line : "The answer comes after two weeks. Days off and trips don't count."}
              </p>
            </>
          ) : (
            <p className="text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
              The numbers couldn&apos;t be read just now. Try again in a minute.
            </p>
          )}
          <DecideTrial id={trial.id} over={progress.over} />
        </Card>
      ) : (
        <Card as="section">
          <StartTrial
            key={last?.id ?? "first"}
            projects={projects.map(({ id, name }) => ({ id, name }))}
            initial={last?.decision === "change" ? { idea: last.idea, measure: last.measure } : null}
          />
        </Card>
      )}
      <Why id="trial" label="Why two weeks?" />

      {past.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel as="h2">Tried before</SectionLabel>
          <Card as="ul" padding="none" className="divide-y px-4">
            {past.map((row) => (
              <li key={row.id} className="py-3" style={{ borderColor: "var(--border-soft)" }}>
                <p className="text-[0.875rem] font-medium [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
                  {row.idea}
                </p>
                <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  {DECISION_LABEL[row.decision!]}
                  {row.line ? ` · ${row.line}` : ""}
                </p>
              </li>
            ))}
          </Card>
        </section>
      ) : null}
    </div>
  );
}
