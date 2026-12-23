import { PageHeader } from "@/components/ui";
import { moveSteps } from "@/lib/apartments";
import { householdMemberNames } from "@/lib/household";
import { loadApartments } from "@/lib/services/apartments";
import { requireViewerContext } from "@/lib/viewer-context";
import { ApartmentBoard } from "./apartment-board";

export const dynamic = "force-dynamic";

// The move: every place we're looking at, what it really costs a month once
// the drive is counted, and the dates that count back from the lease end.

function readNow(): Date {
  return new Date();
}

export default async function ApartmentsPage() {
  const context = await requireViewerContext();
  const [{ apartments, plan }, names] = await Promise.all([
    loadApartments(context.homeUserId),
    context.householdId ? householdMemberNames(context.householdId) : Promise.resolve({} as Record<string, string>),
  ]);
  const options = apartments.filter((a) => !a.current && a.status !== "passed").length;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Apartments"
        backHref="/app/home"
        backLabel="Home"
        subtitle={
          options > 0
            ? `${options} place${options === 1 ? "" : "s"} in the running.`
            : "What each place really costs a month, drive included."
        }
      />
      <ApartmentBoard
        apartments={apartments}
        plan={plan}
        steps={moveSteps(plan, readNow())}
        viewerId={context.ownerUserId}
        names={names}
      />
    </div>
  );
}
