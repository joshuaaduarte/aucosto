// One pick. A video plays right here with nothing beside it; an article opens
// in the browser and waits here to be marked finished.

import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { pickDetail, youtubeId } from "@/lib/better-picks";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { listPicks } from "@/lib/services/better-picks";
import { requireViewerContext } from "@/lib/viewer-context";
import { PickView } from "../_components/pick-view";

export const dynamic = "force-dynamic";

export default async function PickPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const id = decodeURIComponent((await params).id);
  const pick = (await listPicks(context.effectiveUserId)).find((row) => row.id === id);
  if (!pick) notFound();
  return (
    <div className="space-y-5">
      <PageHeader title={pick.title} subtitle={pickDetail(pick)} backHref="/app/picks" backLabel="Watch and read" />
      <PickView id={pick.id} title={pick.title} url={pick.url} kind={pick.kind} videoId={youtubeId(pick.url)} finished={pick.state === "finished"} />
    </div>
  );
}
