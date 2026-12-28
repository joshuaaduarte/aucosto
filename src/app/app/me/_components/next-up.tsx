// What Mini Josh is working toward, right under his apartment: the next step and
// how much focus it takes, the thing he's building from finished tasks, and
// this week's surprise. Rules: src/lib/mini-me-earning.ts. Server-safe.

import { Card, SectionLabel } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { COMEBACK_AFTER_DAYS, PARTS, hoursLabel, type EarningView } from "@/lib/mini-me-earning";

function Bar({ pct, color = "var(--accent)" }: { pct: number; color?: string }) {
  return (
    <span className="block h-2 overflow-hidden rounded-full" style={{ background: "var(--bg-hover)" }} aria-hidden>
      <span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: color }} />
    </span>
  );
}

function Pips({ done, total, color, label }: { done: number; total: number; color: string; label: string }) {
  return (
    <span className="flex gap-1" role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="h-2 min-w-0 flex-1 rounded-full" style={{ background: i < done ? color : "var(--bg-hover)" }} />
      ))}
    </span>
  );
}

const text = { color: "var(--text)" };
const muted = { color: "var(--text-muted)" };

export function NextUp({ earning }: { earning: EarningView }) {
  const { next, nextChapter, build, week } = earning;
  const until = new Date(`${week.until}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const tasksLeft = build ? build.left : 0;
  return (
    <Card as="section" padding="none" data-testid="mini-next-up">
      {next ? (
        <div className="space-y-2 px-4 py-4" data-testid="mini-next-step">
          <SectionLabel as="h2">{next.chapter ? `Chapter ${next.chapter}` : "Next for his place"}</SectionLabel>
          <div className="flex items-center gap-3">
            <span className="text-[1.5rem] leading-none" aria-hidden>
              {next.icon}
            </span>
            <span className="min-w-0 flex-1 text-[1.125rem] font-semibold leading-tight" style={text}>
              {next.name}
            </span>
            <span className="shrink-0 text-[0.875rem] font-semibold tabular-nums" style={text}>
              {hoursLabel(next.hoursLeft)} to go
            </span>
          </div>
          <Bar pct={next.pct} />
          <p className="text-[0.8125rem]" style={muted}>
            {next.blocksLeft === 1 ? "One clean 25-minute block opens it." : `${next.blocksLeft} clean 25-minute blocks${next.soon ? `, ${next.soon} at your pace` : ""}.`}
            {nextChapter ? ` Then chapter ${nextChapter.chapter}: ${nextChapter.name.charAt(0).toLowerCase()}${nextChapter.name.slice(1)}, ${hoursLabel(nextChapter.hoursLeft)} away.` : ""}
          </p>
        </div>
      ) : null}

      {earning.comeback.ready || earning.comeback.today ? (
        <div className="space-y-1 border-t px-4 py-4" style={{ borderColor: "var(--border-soft)" }} data-testid="mini-next-comeback">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[0.875rem] font-semibold" style={text}>
              👋 {earning.comeback.today ? "You came back" : "He saved you a spot"}
            </span>
            <span className="shrink-0 text-[0.8125rem] tabular-nums" style={muted}>
              ⚙️ +{PARTS.comeback}
            </span>
          </div>
          <p className="text-[0.8125rem]" style={muted}>
            {earning.comeback.today
              ? "The first clean block after some days off earned extra parts."
              : `The first clean block after ${COMEBACK_AFTER_DAYS} or more days off earns extra parts. Nothing was lost while you were away.`}
          </p>
          <Why id="comeback" />
        </div>
      ) : null}

      <div className="space-y-2 border-t px-4 py-4" style={{ borderColor: "var(--border-soft)" }} data-testid="mini-next-build">
        {build ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[0.875rem] font-semibold" style={text}>
                {build.icon} Building {build.name}
              </span>
              <span className="shrink-0 text-[0.8125rem] tabular-nums" style={muted}>
                {build.done} of {build.steps}
              </span>
            </div>
            <Pips done={build.done} total={build.steps} color="#5D9A6B" label={`${build.done} of ${build.steps} steps`} />
            <p className="text-[0.8125rem]" style={muted}>
              {build.finished ? "Finished. Open it above." : `${tasksLeft} more ${tasksLeft === 1 ? "step" : "steps"}: each task you finish is one, and your three for the day count twice.`}
            </p>
          </>
        ) : (
          <p className="text-[0.875rem]" style={text}>
            {earning.builds.some((b) => b.state === "open")
              ? "Nothing on the bench. Pick his next build under Builds."
              : "He has built everything he can for now. The next chapter brings more."}
          </p>
        )}
      </div>

      <div className="space-y-2 border-t px-4 py-4" style={{ borderColor: "var(--border-soft)" }} data-testid="mini-next-week">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[0.875rem] font-semibold" style={text}>
            🎁 A good week
          </span>
          <span className="shrink-0 text-[0.8125rem] tabular-nums" style={muted}>
            {Math.min(week.days, week.need)} of {week.need} days
          </span>
        </div>
        <Pips done={week.days} total={week.need} color="#E8C26A" label={`${week.days} of ${week.need} days`} />
        <p className="text-[0.8125rem]" style={muted}>
          {week.earned ? "Done for this week." : `One clean block on ${week.need} days by ${until} leaves him a surprise.`}
        </p>
      </div>
    </Card>
  );
}
