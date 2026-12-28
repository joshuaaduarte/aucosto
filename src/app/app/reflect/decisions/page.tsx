// The big-decision log: what you expect, how sure you are, and what happened.
// Rules: src/lib/decisions.ts.

import { Card, PageHeader, SectionLabel } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { OUTCOME_LABEL, decisionsDue, guessScore } from "@/lib/decisions";
import { localDayKey } from "@/lib/health-trends";
import { listDecisions } from "@/lib/services/decisions";
import { resolveActiveUserId } from "@/lib/viewer-context";
import { CheckDecision, LogDecision, RemoveDecision } from "./decision-forms";

export const dynamic = "force-dynamic";

const dayLabel = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default async function DecisionsPage() {
  const decisions = await listDecisions(await resolveActiveUserId());
  const today = localDayKey(new Date());
  const due = decisionsDue(decisions, today);
  const waiting = decisions.filter((row) => row.outcome === null && row.checkOn > today).sort((a, b) => a.checkOn.localeCompare(b.checkOn));
  const checked = decisions.filter((row) => row.outcome !== null);
  const score = guessScore(decisions);

  return (
    <div className="space-y-6">
      <PageHeader title="Big decisions" subtitle="Write the guess down now, so you can check it later." backHref="/app/reflect" />

      {due.map((row) => (
        <Card key={row.id} as="section" className="space-y-2" data-testid="decision-due">
          <SectionLabel>Time to look back</SectionLabel>
          <p className="text-[1rem] font-semibold [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>
            {row.decision}
          </p>
          <CheckDecision id={row.id} expect={row.expect} sure={row.sure} />
        </Card>
      ))}

      <Card as="section">
        <LogDecision today={today} />
      </Card>
      <Why id="decision-log" label="Why write it down?" />

      {waiting.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel as="h2">Waiting</SectionLabel>
          <Card as="ul" padding="none" className="divide-y px-4">
            {waiting.map(({ id, decision, expect, sure, checkOn }) => (
              <li key={id} className="flex items-start justify-between gap-3 py-3" style={{ borderColor: "var(--border-soft)" }}>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                    {decision}
                  </p>
                  <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                    {sure}% sure: {expect} · {dayLabel(checkOn)}
                  </p>
                </div>
                <RemoveDecision row={{ id, decision, expect, sure, checkOn }} />
              </li>
            ))}
          </Card>
        </section>
      ) : null}

      {checked.length > 0 ? (
        <section className="space-y-2">
          <SectionLabel as="h2">Looked back on</SectionLabel>
          {score ? (
            <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
              {score.line}
            </p>
          ) : null}
          <Card as="ul" padding="none" className="divide-y px-4">
            {checked.map((row) => (
              <li key={row.id} className="py-3 [overflow-wrap:anywhere]" style={{ borderColor: "var(--border-soft)" }}>
                <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                  {row.decision}
                </p>
                <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                  {OUTCOME_LABEL[row.outcome!]} · {row.sure}% sure: {row.expect}
                </p>
              </li>
            ))}
          </Card>
        </section>
      ) : null}
    </div>
  );
}
