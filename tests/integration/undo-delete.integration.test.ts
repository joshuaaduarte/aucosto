// Undo after a delete brings the same row back, with its links.
//
// Run with: npm run test:integration
import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createCalendarItem, deleteCalendarItem, listCalendarItems, restoreCalendarItem } from "@/lib/services/calendar";
import { deleteDoItem, restoreDoItem } from "@/lib/services/do";
import { deleteEntry, restoreEntry } from "@/lib/services/time";

let userId: string;
let otherId: string;
const start = new Date("2026-11-02T18:00:00Z");
const end = new Date("2026-11-02T19:00:00Z");

beforeAll(async () => {
  const stamp = Date.now();
  const [user, other] = await Promise.all(
    ["a", "b"].map((name) =>
      prisma.user.create({ data: { email: `integration-undo-${name}-${stamp}@test.local`, name: "Integration Test" } }),
    ),
  );
  userId = user!.id;
  otherId = other!.id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherId] } } });
  await prisma.$disconnect();
});

it("brings a task back with its tracked time", async () => {
  const task = await prisma.doItem.create({ data: { userId, title: "Call the bank", lane: "today", notes: "ask about fees" } });
  const entry = await prisma.timeEntry.create({ data: { userId, label: "Call", doItemId: task.id, startedAt: start, endedAt: end } });
  const deleted = (await deleteDoItem(userId, task.id))!;
  expect((await prisma.timeEntry.findUnique({ where: { id: entry.id } }))?.doItemId).toBeNull();
  await restoreDoItem(userId, deleted);
  await restoreDoItem(userId, deleted); // a second tap changes nothing
  const back = await prisma.doItem.findUnique({ where: { id: task.id } });
  expect(back).toMatchObject({ title: "Call the bank", lane: "today", notes: "ask about fees", createdAt: task.createdAt });
  expect((await prisma.timeEntry.findUnique({ where: { id: entry.id } }))?.doItemId).toBe(task.id);
});

it("brings an entry back with its links, and never a second running timer", async () => {
  const block = await createCalendarItem(userId, { title: "Read", startsAt: start, endsAt: end });
  const entry = await prisma.timeEntry.create({
    data: { userId, label: "Read", notes: "ch 3", startedAt: start, endedAt: end, calendarEventId: block.id },
  });
  await restoreEntry(userId, (await deleteEntry(userId, entry.id))!);
  expect(await prisma.timeEntry.findUnique({ where: { id: entry.id } })).toEqual(entry);

  const running = await prisma.timeEntry.create({ data: { userId, label: "Walk", startedAt: start } });
  const deleted = (await deleteEntry(userId, running.id))!;
  const next = await prisma.timeEntry.create({ data: { userId, label: "Cook", startedAt: end } });
  await expect(restoreEntry(userId, deleted)).rejects.toThrow(/Another timer/);
  await prisma.timeEntry.delete({ where: { id: next.id } });
});

it("drops links to things that belong to someone else", async () => {
  const theirs = await prisma.doItem.create({ data: { userId: otherId, title: "Theirs" } });
  const entry = await prisma.timeEntry.create({ data: { userId, label: "Mine", startedAt: start, endedAt: end } });
  const deleted = (await deleteEntry(userId, entry.id))!;
  await restoreEntry(userId, { row: { ...deleted.row, doItemId: theirs.id } });
  expect((await prisma.timeEntry.findUnique({ where: { id: entry.id } }))?.doItemId).toBeNull();
  expect(await deleteDoItem(userId, theirs.id)).toBeNull();
});

it("brings back a repeating block, and one day of it", async () => {
  const range = { from: new Date("2026-11-01T00:00:00Z"), to: new Date("2026-11-08T00:00:00Z") };
  const titles = async () => (await listCalendarItems(userId, range)).filter((i) => i.title === "Gym" && i.status !== "cancelled");
  const series = await createCalendarItem(userId, {
    title: "Gym", startsAt: start, endsAt: end, recurrenceRule: { frequency: "daily", interval: 1 },
  } as Parameters<typeof createCalendarItem>[1]);
  const before = await titles();
  expect(before.length).toBeGreaterThan(3);

  const day = before.find((item) => item.id.includes("::"))!;
  const deletedDay = (await deleteCalendarItem(userId, day.id))!;
  expect(await titles()).toHaveLength(before.length - 1);
  await restoreCalendarItem(userId, deletedDay);
  expect(await titles()).toHaveLength(before.length);

  const deleted = (await deleteCalendarItem(userId, series.id))!;
  expect(await titles()).toHaveLength(0);
  await restoreCalendarItem(userId, deleted);
  expect((await titles()).map((item) => item.id)).toEqual(before.map((item) => item.id));
});
