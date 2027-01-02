// Your day: where you stopped, drawn on a map and listed as a line of stops
// with Aucosto's guess at what each one was. One tap logs the time. Owner
// only. Rules: src/lib/day-stops.ts; loader: src/lib/day-recap.ts.

import Link from "@/components/app-link";
import { redirect } from "next/navigation";
import { EmptyState, PageHeader } from "@/components/ui";
import { loadDayRecap } from "@/lib/day-recap";
import { PARTNER_HOME_PATH } from "@/lib/household-access";
import { requireViewerContext } from "@/lib/viewer-context";
import { DayBoard } from "./_components/day-board";
import { SavePlaces } from "./_components/save-places";
import { StopsSwitch } from "./_components/stops-switch";
import { dayParam, stopViews, summaryLine } from "./_lib";

export const dynamic = "force-dynamic";

/** The asked-for day, or today; never the future. */
function readDay(value: string | undefined): { day: Date; now: Date; isToday: boolean } {
  const now = new Date();
  const asked = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : now;
  const day = Number.isNaN(asked.getTime()) || asked > now ? now : asked;
  return { day, now, isToday: dayParam(day) === dayParam(now) };
}

export default async function DayPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const context = await requireViewerContext();
  if (context.role !== "owner") redirect(PARTNER_HOME_PATH);
  const { day, now, isToday } = readDay((await searchParams).date);
  const recap = await loadDayRecap(
    { userId: context.effectiveUserId, financeUserId: context.financeVisible ? context.financeUserId : null },
    day,
    now,
  );
  const shift = (days: number) => {
    const other = new Date(day);
    other.setDate(other.getDate() + days);
    return `/app/day?date=${dayParam(other)}`;
  };
  const key = dayParam(day);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Your day"
        eyebrow={day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        subtitle={recap.stops.length > 0 ? summaryLine(recap.summary) : undefined}
        actions={
          <>
            <Link href={shift(-1)} className="btn-ghost h-9 px-3 text-[0.8125rem]">
              ← Day before
            </Link>
            {isToday ? null : (
              <Link href={shift(1)} className="btn-ghost h-9 px-3 text-[0.8125rem]">
                Day after →
              </Link>
            )}
          </>
        }
      />
      <StopsSwitch mode="offer" />
      <SavePlaces places={recap.save.map((item) => ({ name: item.name, visits: item.visits }))} />
      {recap.stops.length > 0 ? (
        <DayBoard key={key} stops={stopViews(recap.stops, recap.from, recap.to)} day={key} />
      ) : (
        <EmptyState
          icon="🗺️"
          title={recap.hasAny ? "No stops this day" : "Your days will draw themselves here"}
          body={
            recap.hasAny
              ? "Your iPhone didn't notice a stop of 5 minutes or more."
              : "Open Aucosto on your iPhone and turn on Your day. The places you stop at show up here, named and ready to log."
          }
        />
      )}
    </div>
  );
}
