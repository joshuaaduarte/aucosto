// "Why?" beside a piece of advice: opens in place to say how strong the
// evidence is, what was found, what it doesn't show, and the sources.
// Entries live in src/lib/research.ts. Plain <details>, no client JS. Render
// it from a server component (pass it to a client card as children) so the
// research list stays out of the browser bundle.

import Link from "@/components/app-link";
import { BASIS_LABEL, adviceFor, type Advice, type AdviceId } from "@/lib/research";

export function AdviceEvidence({ advice }: { advice: Advice }) {
  return (
    <div className="space-y-1 text-[0.75rem] leading-[1.5]" style={{ color: "var(--text-muted)" }}>
      <p>
        <span className="font-semibold" style={{ color: "var(--text)" }}>
          {BASIS_LABEL[advice.basis]}.
        </span>{" "}
        {advice.found}
      </p>
      {advice.limits ? <p>{advice.limits}</p> : null}
      {advice.sources.length > 0 ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          {advice.sources.map((source) => (
            <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              {source.label}
            </a>
          ))}
        </p>
      ) : null}
    </div>
  );
}

export type WhyProps = {
  id: AdviceId;
  /** The words to tap, when a bare "Why?" isn't clear enough. */
  label?: string;
  /** Link to the whole list; off where a household partner can see the page. */
  list?: boolean;
  className?: string;
};

export function Why({ id, label = "Why?", list = true, className = "" }: WhyProps) {
  const advice = adviceFor(id);
  return (
    <details className={className} data-testid={`why-${id}`}>
      <summary
        className="inline-flex cursor-pointer list-none items-center text-[0.75rem] font-medium underline underline-offset-2 [@media(pointer:coarse)]:min-h-9 [&::-webkit-details-marker]:hidden"
        style={{ color: "var(--text-faint)" }}
      >
        {label}
      </summary>
      <div className="mt-1 space-y-1 border-l-2 pl-3" style={{ borderColor: "var(--border-soft)" }}>
        <AdviceEvidence advice={advice} />
        {list ? (
          <Link
          href={`/app/insights/research#${id}`}
          className="inline-block text-[0.75rem] underline underline-offset-2"
          style={{ color: "var(--text-faint)" }}
        >
          All of Aucosto&apos;s reasons
          </Link>
        ) : null}
      </div>
    </details>
  );
}
