// Undo after a delete. The delete hands the browser a copy of what it removed;
// tapping Undo sends the copy back and the same row returns under the same id,
// so its dates, history and links (all kept by id) still belong to it.
//
// The copy passes through the browser, so it is checked here on the way back,
// and the services check that every id in it belongs to the person. Pure: no
// DB access. Tested in tests/deleted-rows.test.ts.

import { z } from "zod";

const id = z.string().min(1).max(200);
const text = z.string().max(20_000);
const ids = z.array(id).max(2000);

export const deletedTaskSchema = z.object({
  row: z.object({
    id,
    projectId: id.nullable(),
    habitId: id.nullable(),
    title: text.min(1),
    bucket: text.nullable(),
    lane: z.string().max(40),
    status: z.string().max(40),
    estimatedMinutes: z.number().int().nullable(),
    actualMinutes: z.number().int().nullable(),
    notes: text.nullable(),
    completedAt: z.date().nullable(),
    lastWorkedAt: z.date().nullable(),
    createdAt: z.date(),
  }),
  /** Time entries that pointed at the task; the delete clears the link. */
  timeEntryIds: ids,
});

export const deletedEntrySchema = z.object({
  row: z.object({
    id,
    doItemId: id.nullable(),
    habitId: id.nullable(),
    projectId: id.nullable(),
    label: text.min(1),
    category: text.nullable(),
    startedAt: z.date(),
    endedAt: z.date().nullable(),
    notes: text.nullable(),
    createdAt: z.date(),
    calendarEventId: id.nullable(),
  }),
});

export const deletedBlockSchema = z.union([
  /** One day of a repeating block: the delete added a "cancelled" copy, so Undo removes that. */
  z.object({ kind: z.literal("occurrence"), cancelledId: id }),
  z.object({
    kind: z.literal("block"),
    row: z.object({
      id,
      title: text.min(1),
      kind: z.string().max(40),
      status: z.string().max(40),
      startsAt: z.date(),
      endsAt: z.date(),
      allDay: z.boolean(),
      categoryId: id.nullable(),
      // Calendar feeds are read-only copies; they never come back this way.
      sourceTool: z.string().max(40).refine((tool) => tool !== "feed").nullable(),
      sourceRefId: id.nullable(),
      notes: text.nullable(),
      location: text.nullable(),
      externalId: z.string().max(500).nullable(),
      recurrenceRule: z
        .object({
          frequency: z.enum(["daily", "weekly", "monthly"]),
          interval: z.number().optional(),
          weekdays: z.array(z.number()).optional(),
          until: z.string().nullish(),
        })
        .nullable(),
      recurrenceParentId: id.nullable(),
      recurrenceOriginalStart: z.date().nullable(),
      createdAt: z.date(),
    }),
    timeEntryIds: ids,
  }),
]);

export type DeletedTask = z.infer<typeof deletedTaskSchema>;
export type DeletedEntry = z.infer<typeof deletedEntrySchema>;
export type DeletedBlock = z.infer<typeof deletedBlockSchema>;
