// Watch and read: what to reach for instead of a feed. The same list feeds
// the pause and lock screens one at a time (src/lib/better-picks.ts).

import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { Why } from "@/components/ui/why";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { listPicks } from "@/lib/services/better-picks";
import { requireViewerContext } from "@/lib/viewer-context";
import { AddPick } from "./_components/add-pick";
import { PickList } from "./_components/pick-list";

export const dynamic = "force-dynamic";

export default async function PicksPage() {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const picks = await listPicks(context.effectiveUserId);
  const finished = picks.filter((pick) => pick.state === "finished").length;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Watch and read"
        subtitle={finished > 0 ? `Better than a feed. ${finished} finished so far.` : "Better than a feed. One shows up each time an app is paused."}
      />
      <AddPick />
      <PickList picks={picks} />
      <Why id="better-picks" label="Why these instead?" />
    </div>
  );
}
