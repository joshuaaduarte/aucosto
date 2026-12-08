import Link from "next/link";
import { getViewerContext } from "@/lib/viewer-context";
import { listGiftIdeasByPerson, listPersons } from "@/lib/services/rolodex";
import { listOccasions } from "@/lib/services/rolodex-gifts";
import { GiftsBoard } from "./gifts-board";

export const dynamic = "force-dynamic";

// Gift lists per occasion: who gets what, what it costs, what's bought,
// against a budget. Bought gifts can go to Money → Needs you for approval.

export default async function GiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ person?: string; occasion?: string }>;
}) {
  const { person: personParam, occasion: occasionParam } = await searchParams;
  const context = await getViewerContext();
  if (!context) return null;
  const userId = context.effectiveUserId;

  const [occasions, people, ideas] = await Promise.all([
    listOccasions(userId),
    listPersons(userId, { contactKind: "person" }).catch(() => []),
    listGiftIdeasByPerson(userId),
  ]);

  const focusOccasion =
    occasions.find((occasion) => occasion.key === occasionParam)?.name ?? occasions[0]?.name ?? "";

  return (
    <div className="space-y-6">
      <div className="fade-in space-y-3">
        <Link
          href="/app/rolodex"
          className="inline-flex items-center gap-1 text-[0.8125rem] font-medium hover:underline"
          style={{ color: "var(--text-muted)" }}
        >
          ← Rolodex
        </Link>
        <header>
          <h1
            className="text-[1.5rem] font-bold tracking-tight sm:text-[1.875rem]"
            style={{ color: "var(--text)", letterSpacing: "-0.025em" }}
          >
            Gifts
          </h1>
          <p className="mt-1 text-[0.875rem]" style={{ color: "var(--text-muted)" }}>
            One list per occasion. Mark a gift bought and it can go to Money for approval.
          </p>
        </header>
      </div>

      <GiftsBoard
        occasions={occasions.map((occasion) => ({
          key: occasion.key,
          name: occasion.name,
          budgetCents: occasion.budgetCents,
          plannedCents: occasion.plannedCents,
          boughtCents: occasion.boughtCents,
          giftCount: occasion.giftCount,
          boughtCount: occasion.boughtCount,
          people: occasion.people.map((person) => ({
            personId: person.personId,
            personName: person.personName,
            gifts: person.gifts.map((gift) => ({
              id: gift.id,
              idea: gift.idea,
              priceCents: gift.priceCents,
              status: gift.status,
            })),
          })),
        }))}
        people={people.map((person) => ({
          id: person.id,
          name: person.displayName,
          ideas: ideas.get(person.id) ?? [],
        }))}
        defaultOccasion={focusOccasion}
        defaultPersonId={people.some((person) => person.id === personParam) ? personParam! : null}
        canSendToMoney={context.financeVisible && !context.accessRemoved}
      />
    </div>
  );
}
