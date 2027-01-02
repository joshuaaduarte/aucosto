// Walking back into a house you're staying at starts nothing; the first
// arrival at a place still starts the block planned there.
//
// Run with: npm run test:integration
import { afterAll, beforeAll, expect, it } from "vitest";
import { confirmCalendarEvent } from "@/lib/event-confirmations";
import { applyPhoneSync } from "@/lib/place-timers";
import { prisma } from "@/lib/prisma";
import { createCalendarItem } from "@/lib/services/calendar";
import { getRunningEntry } from "@/lib/services/time";

const userIds: string[] = [];
const house = "Ana's Family Home";
const now = new Date();
now.setHours(14, 28, 0, 0);
if (now > new Date()) now.setDate(now.getDate() - 1);
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

async function setUp() {
  const user = await prisma.user.create({ data: { email: `integration-places-${Date.now()}-${userIds.length}@test.local` } });
  userIds.push(user.id);
  const eve = await createCalendarItem(user.id, { title: "New Year's Eve", startsAt: ago(21 * 60), endsAt: ago(15 * 60) });
  await createCalendarItem(user.id, { title: "New Year's Day", startsAt: ago(3 * 60), endsAt: ago(-5 * 60) });
  return { userId: user.id, eveId: eve.id };
}

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

const sync = (userId: string, crossings: Array<{ kind: "arrive" | "leave"; at: Date }>) =>
  applyPhoneSync(userId, { segments: [], crossings: crossings.map((item) => ({ ...item, place: house })) }, now);

it("starts nothing when you step back into the house you slept in, or confirm yesterday", async () => {
  const { userId, eveId } = await setUp();
  await sync(userId, [
    { kind: "arrive", at: ago(24 * 60) },
    { kind: "leave", at: ago(8) },
    { kind: "arrive", at: ago(1) },
  ]);
  expect(await getRunningEntry(userId)).toBeNull();
  await confirmCalendarEvent(userId, eveId, now);
  expect(await getRunningEntry(userId)).toBeNull();
});

it("still starts the planned block on a first arrival", async () => {
  const { userId } = await setUp();
  const result = await sync(userId, [{ kind: "arrive", at: ago(1) }]);
  expect(result.started).toBe("New Year's Day");
});
