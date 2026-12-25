// Places: the places Aucosto notices you arrive at and leave, on a map.
// Add one by searching an address, using where you are, or tapping the map,
// then set how big its circle is. Owner only. Rules: src/lib/places-map.ts.

import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { requireViewerContext } from "@/lib/viewer-context";
import { listSavedPlaces } from "@/lib/services/places";
import { PhonePlacesPanel } from "./_components/phone-places-panel";
import { PlacesBoard } from "./_components/places-board";

export const dynamic = "force-dynamic";

export default async function PlacesPage() {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const places = await listSavedPlaces(context.effectiveUserId);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Places"
        subtitle="Where Aucosto notices you arrive and leave. Tap the map, search an address, or use where you are."
      />
      <PhonePlacesPanel />
      <PlacesBoard places={places} />
    </div>
  );
}
