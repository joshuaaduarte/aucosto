// Loads Projects → Timeline.

import { byNextStage, timelineWindow } from "@/lib/project-timeline";
import { defaultProjectColor } from "@/lib/projects";
import { listDecideBy } from "@/lib/services/decide-by";
import { listProjectTimelines } from "@/lib/services/project-timeline";
import { listBoardProjects } from "@/lib/services/projects";
import { ProjectTimeline, type TimelineRow } from "./project-timeline";

export async function TimelineSection({ userId, today }: { userId: string; today: string }) {
  const [cards, timelines, decideBy] = await Promise.all([
    listBoardProjects(userId),
    listProjectTimelines(userId),
    listDecideBy(userId),
  ]);
  const all: TimelineRow[] = cards.flatMap((card, index) => {
    if (card.status === "done") return [];
    const decide = decideBy.get(card.id);
    return [
      {
        id: card.id,
        name: card.name,
        // Same colour as on the board.
        color: card.area?.color ?? defaultProjectColor(index),
        stages: timelines.get(card.id) ?? [],
        decideBy: decide && !decide.answer ? decide.on : null,
      },
    ];
  });
  const rows = byNextStage(all.filter((row) => row.stages.length > 0), today);
  return (
    <ProjectTimeline
      rows={rows}
      undated={all.filter((row) => row.stages.length === 0)}
      window={timelineWindow(rows.flatMap((row) => row.stages), today)}
      today={today}
    />
  );
}
