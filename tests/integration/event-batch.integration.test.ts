// Event reads made at the same moment go to the database as one query
// (services/events.ts). They must give exactly what asking one by one gives:
// same rows, same order, real Dates and parsed meta.
//
// Run with: npm run test:integration
import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { toolForEventType } from "@/lib/event-tool";
import { findLatestEvent, listEventsOfTypeSince } from "@/lib/services/events";

const TYPES = ["do.completed", "time.stopped", "phone.app_opened", "phone.app_closed", "project.work_set"];
let userId: string;
let otherId: string;
const start = Date.UTC(2026, 10, 1, 7, 30, 15, 123);

beforeAll(async () => {
  const stamp = Date.now();
  const [user, other] = await Promise.all(
    ["a", "b"].map((name) =>
      prisma.user.create({ data: { email: `integration-event-batch-${name}-${stamp}@test.local`, name: "Integration Test" } }),
    ),
  );
  userId = user!.id;
  otherId = other!.id;
  await prisma.event.createMany({
    data: [userId, otherId].flatMap((owner) =>
      TYPES.flatMap((type, t) =>
        Array.from({ length: 12 }, (_, n) => ({
          userId: owner,
          tool: toolForEventType(type)!,
          type,
          refId: n % 2 ? `ref-${n}` : null,
          meta: n % 3 ? { n, nested: { ok: true } } : undefined,
          at: new Date(start + n * 86_400_000 + t * 1000),
        })),
      ),
    ),
  });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherId].filter(Boolean) } } });
});

it("answers a batch exactly as separate queries would", async () => {
  const alone = (owner: string, type: string, since: Date, limit: number) =>
    prisma.event.findMany({
      where: { userId: owner, type, at: { gte: since } },
      orderBy: { at: "desc" },
      take: limit,
    });
  const asks = [userId, otherId].flatMap((owner) =>
    TYPES.flatMap((type) =>
      [
        { since: new Date(0), limit: 200 },
        { since: new Date(start + 5 * 86_400_000), limit: 3 },
        { since: new Date(start + 11 * 86_400_000 + 60_000), limit: 10 },
      ].map((window) => ({ owner, type, ...window })),
    ),
  );
  const [batched, latest] = await Promise.all([
    Promise.all(asks.map((ask) => listEventsOfTypeSince(ask.owner, ask.type, ask.since, { limit: ask.limit }))),
    Promise.all([...TYPES, "do.tidied"].map((type) => findLatestEvent(userId, type))),
  ]);
  for (const [index, ask] of asks.entries()) {
    expect(batched[index]).toEqual(await alone(ask.owner, ask.type, ask.since, ask.limit));
  }
  expect(batched[0]).toHaveLength(12);
  expect(batched[0]![0]!.at).toBeInstanceOf(Date);
  expect(latest.map((event) => event?.type ?? null)).toEqual([...TYPES, null]);
});
