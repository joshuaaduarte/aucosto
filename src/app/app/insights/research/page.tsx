// Every piece of advice Aucosto gives and what it rests on, from
// src/lib/research.ts. Linked from each "Why?" and from Insights.

import { redirect } from "next/navigation";
import { Card, PageHeader, SectionLabel } from "@/components/ui";
import { AdviceEvidence } from "@/components/ui/why";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { ADVICE, BASIS_LABEL, BASIS_MEANING, adviceByArea, type Basis } from "@/lib/research";
import { requireViewerContext } from "@/lib/viewer-context";

export const dynamic = "force-dynamic";

const BASES: Basis[] = ["strong", "mixed", "yours", "thumb"];

export default async function ResearchPage() {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  return (
    <div className="space-y-6" data-testid="research-page">
      <PageHeader
        title="Why Aucosto says that"
        subtitle="Every piece of advice, and how much evidence is behind it."
        backHref="/app/insights"
      />
      <Card as="section">
        <dl className="grid gap-3 sm:grid-cols-2">
          {BASES.map((basis) => (
            <div key={basis}>
              <dt className="text-[0.875rem] font-semibold" style={{ color: "var(--text)" }}>
                {BASIS_LABEL[basis]} · {ADVICE.filter((entry) => entry.basis === basis).length}
              </dt>
              <dd className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }}>
                {BASIS_MEANING[basis]}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
          Written from study abstracts and summaries, last checked December 2026. General information, not medical or
          financial advice.
        </p>
      </Card>
      {adviceByArea().map(({ area, entries }) => (
        <section key={area} className="space-y-3">
          <SectionLabel as="h2">{area}</SectionLabel>
          <Card as="ul" padding="none" className="divide-y px-4">
            {entries.map((entry) => (
              <li key={entry.id} id={entry.id} className="scroll-mt-20 space-y-1 py-3" style={{ borderColor: "var(--border-soft)" }}>
                <p className="text-[0.875rem] font-medium" style={{ color: "var(--text)" }}>
                  {entry.rule}
                </p>
                <AdviceEvidence advice={entry} />
              </li>
            ))}
          </Card>
        </section>
      ))}
    </div>
  );
}
