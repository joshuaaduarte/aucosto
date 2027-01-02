import Link from "@/components/app-link";
import { Card, EmptyState, PageHeader, SectionLabel } from "@/components/ui";
import { isTrueExpenseTransaction } from "@/lib/finance-types";
import { formatUSDFromCents } from "@/lib/money";
import { localDayKey } from "@/lib/plan-baseline";
import { budgetLine } from "@/lib/rolodex-gifts";
import { homeZone, sameClock, zoneName } from "@/lib/server-zone";
import { listCalendarItems } from "@/lib/services/calendar";
import { listTransactions } from "@/lib/services/finance";
import { listHomeLists } from "@/lib/services/home";
import { listOccasions } from "@/lib/services/rolodex-gifts";
import { listTrips } from "@/lib/services/trips";
import { leadTrip, packingListName, tripRange, tripWhen, type Trip } from "@/lib/trips";
import { requireViewerContext, type ViewerContext } from "@/lib/viewer-context";
import { ListCard } from "../home/_components/lists";
import { StartPacking, TripForm } from "./_components/trip-form";

export const dynamic = "force-dynamic";

/** Plans under one heading per day, in the destination's clock. */
function plansByDay<T extends { startsAt: Date }>(plans: T[], zone: string) {
  const days: Array<{ label: string; items: T[] }> = [];
  for (const item of plans) {
    const label = item.startsAt.toLocaleDateString("en-US", {
      timeZone: zone,
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    const last = days.at(-1);
    if (last?.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }
  return days;
}

const muted = { color: "var(--text-muted)" };

export default async function TripsPage() {
  const context = await requireViewerContext();
  const trips = await listTrips(context.effectiveUserId);
  const today = localDayKey(new Date());
  const lead = leadTrip(trips, today);
  const others = trips.filter((trip) => trip.id !== lead?.id);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Trips"
        subtitle="While you're away, habits and streaks rest, work tasks wait unless they're due, and the clock follows your phone."
      />
      {lead ? (
        <TripView trip={lead} today={today} context={context} />
      ) : (
        <>
          <EmptyState icon="🧳" title="No trip coming up" body="Add the dates and the rest of the app makes room for it." />
          <TripForm open />
        </>
      )}
      {others.length > 0 ? (
        <section className="space-y-3">
          <SectionLabel as="h2">Other trips</SectionLabel>
          {others.map((trip) => (
            <div key={trip.id} className="space-y-1">
              <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
                {trip.name} <span style={muted}>· {tripRange(trip)} · {tripWhen(trip, today)}</span>
              </p>
              <TripForm trip={trip} />
            </div>
          ))}
        </section>
      ) : null}
      {lead ? <TripForm /> : null}
    </div>
  );
}

async function TripView({ trip, today, context }: { trip: Trip; today: string; context: ViewerContext }) {
  // A day either side: the days are cut in the destination's clock below.
  const from = new Date(`${trip.startOn}T00:00:00`);
  from.setDate(from.getDate() - 1);
  const to = new Date(`${trip.endOn}T00:00:00`);
  to.setDate(to.getDate() + 2);
  const [items, lists, occasions, spending] = await Promise.all([
    listCalendarItems(context.effectiveUserId, { from, to }).catch(() => []),
    listHomeLists(context.homeUserId).catch(() => []),
    listOccasions(context.effectiveUserId).catch(() => []),
    context.financeVisible
      ? listTransactions(context.financeUserId, { since: from, limit: 1000 }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const list = lists.find((l) => l.id === trip.packingListId) ?? lists.find((l) => l.name === packingListName(trip.name));
  const zone = trip.zone ?? homeZone();
  const dayIn = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: zone });
  const inTrip = (day: string) => day >= trip.startOn && day <= trip.endOn;
  const plans = items.filter(
    (item) =>
      item.status !== "cancelled" && !item.allDay && item.sourceTool !== "feed" && inTrip(dayIn(item.startsAt)) && dayIn(item.startsAt) >= today,
  );
  const spentCents = spending
    .filter((tx) => isTrueExpenseTransaction(tx) && inTrip(localDayKey(tx.date)))
    .reduce((sum, tx) => sum - tx.amount, 0);
  const occasion = occasions.find((o) => o.name.toLowerCase().includes(trip.name.toLowerCase()));

  return (
    <div className="space-y-8">
      <Card className="space-y-2">
        <p className="text-[1.25rem] font-semibold" style={{ color: "var(--text)" }}>
          {trip.name}
        </p>
        <p className="text-[0.875rem]" style={muted}>
          {tripRange(trip)} · {tripWhen(trip, today)}
          {trip.zone && !sameClock(trip.zone, homeZone(), from) ? ` · ${zoneName(trip.zone, from)}` : ""}
        </p>
        {context.financeVisible ? (
          <p className="text-[0.875rem]" style={muted}>
            {trip.budgetCents
              ? `${formatUSDFromCents(spentCents)} spent of ${formatUSDFromCents(trip.budgetCents)}`
              : `${formatUSDFromCents(spentCents)} spent, no budget set`}
          </p>
        ) : null}
        <p className="text-[0.875rem]" style={muted}>
          <Link
            href={occasion ? `/app/rolodex/gifts?occasion=${encodeURIComponent(occasion.key)}` : "/app/rolodex/gifts"}
            className="underline underline-offset-2"
          >
            Gifts
          </Link>
          {occasion ? `: ${budgetLine(occasion)}` : `: no list named after ${trip.name} yet`}
        </p>
        <TripForm trip={trip} />
      </Card>

      <section className="space-y-3">
        <SectionLabel as="h2">Packing</SectionLabel>
        {list ? (
          <ListCard
            list={{
              id: list.id,
              name: list.name,
              emoji: list.emoji,
              items: list.items.map((item) => ({ id: item.id, title: item.title, checked: item.checkedAt != null, addedBy: null })),
            }}
            showAttribution={false}
            placeholder="Charger, passport, socks…"
            verb="pack"
          />
        ) : (
          <StartPacking tripId={trip.id} />
        )}
      </section>

      <section className="space-y-3">
        <SectionLabel as="h2">Plans</SectionLabel>
        {plans.length > 0 ? (
          <Card padding="sm" className="space-y-4 text-[0.875rem]">
            {plansByDay(plans, zone).map((day) => (
              <div key={day.label}>
                <SectionLabel>{day.label}</SectionLabel>
                <ul className="mt-1.5 space-y-1.5">
                  {day.items.map((item) => (
                    <li key={item.id} className="flex gap-3">
                      <span className="w-[4.5rem] shrink-0 tabular-nums" style={muted}>
                        {item.startsAt.toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" })}
                      </span>
                      <span className="min-w-0" style={{ color: "var(--text)" }}>
                        {item.title}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Card>
        ) : (
          <p className="text-[0.875rem]" style={muted}>
            Nothing on the calendar for these days yet.
          </p>
        )}
      </section>
    </div>
  );
}
