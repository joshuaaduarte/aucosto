// Assistant action executor — Zod input schemas for every action.
// (Split out of the former single-file assistant-action-executor.ts.)

import "server-only";
import { PICK_TITLE_MAX, PICK_TOPIC_KEYS } from "@/lib/better-picks";
import { z } from "zod";
import { TASK_AREAS } from "@/lib/task-areas";

/** "YYYY-MM-DD" local day; null or "" clears it. */
const TaskDay = z
  .union([z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "use YYYY-MM-DD (local day)"), z.null()])
  .optional();
/** "every day", "every week", "every 3 days", "every saturday"…; null or "" clears. */
const TaskRepeat = z.union([z.string().max(40), z.null()]).optional();

export const CreateTaskInput = z.object({
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  projectName: z.string().optional(),
  bucket: z.enum(["today", "next", "later", "someday", "backlog"]).default("someday"),
  notes: z.string().optional(),
  startOn: TaskDay,
  dueOn: TaskDay,
  repeat: TaskRepeat,
});

export const CompleteTaskInput = z.object({
  taskId: z
    .string({ error: "taskId is required" })
    .min(1, "taskId cannot be empty"),
});

export const UpdateTaskInput = z.object({
  taskId: z
    .string({ error: "taskId is required" })
    .min(1, "taskId cannot be empty"),
  title: z.string().min(1, "title cannot be empty").max(200, "title must be 200 characters or fewer").optional(),
  bucket: z.enum(["today", "next", "later", "someday"]).optional(),
  area: z.enum(TASK_AREAS).nullable().optional(),
  projectName: z.string().optional(),
  startOn: TaskDay,
  dueOn: TaskDay,
  repeat: TaskRepeat,
});

export const TidyTasksInput = z.object({
  /** true: only list what would move. */
  preview: z.boolean().optional(),
});

export const CreateCalendarBlockInput = z.object({
  /** Makes this a project block (a home slot): time logged in it counts toward the project. */
  projectName: z.string().min(1).max(200).optional(),
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  date: z
    .string({ error: "date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD (e.g. 2026-10-16)"),
  startTime: z
    .string({ error: "startTime is required" })
    .regex(/^\d{2}:\d{2}$/, "startTime must be HH:MM from 00:00 to 23:59"),
  endTime: z
    .string({ error: "endTime is required" })
    .regex(/^\d{2}:\d{2}$/, "endTime must be HH:MM from 00:00 to 23:59"),
  notes: z.string().optional(),
  /** Where it happens: a saved place's name lets the plan screen check the drive. */
  location: z.string().max(300).optional(),
});

export const StartTimerInput = z.object({
  /** Counts the time toward this project (exact name). Omit to infer it from a category that names a project. */
  projectName: z.string().min(1).max(200).optional(),
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  categoryName: z.string().optional(),
  habitName: z.string().optional(),
  personNames: z.array(z.string()).optional(),
  /** Explicit calendar block id (or virtual recurrence-occurrence id). */
  calendarEventId: z.string().min(1).optional(),
  /** Fuzzy-matched against today's calendar blocks (warn-and-skip). */
  calendarTitle: z.string().min(1).max(200).optional(),
});

export const StopTimerInput = z.object({
  entryId: z.string().optional(),
  endedAtLocal: z.string().optional(), // "YYYY-MM-DDTHH:MM:SS" local time; omit for now
  note: z.string().optional(),
});

export const SwapTimerInput = z.object({
  /** Counts the time toward this project (exact name). Omit to infer it from a category that names a project. */
  projectName: z.string().min(1).max(200).optional(),
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  note: z.string().optional(), // saved onto the STOPPED entry
  categoryName: z.string().optional(),
  habitName: z.string().optional(),
  personNames: z.array(z.string()).optional(), // linked to the NEW timer
});

export const EditTimeEntryInput = z.object({
  /** Counts the time toward this project (exact name). Omit to infer it from a category that names a project. */
  projectName: z.string().min(1).max(200).optional(),
  entryId: z
    .string({ error: "entryId is required — copy the id from the Time view" })
    .min(1, "entryId cannot be empty"),
  title: z.string().min(1, "title cannot be empty").max(200, "title must be 200 characters or fewer").optional(),
  startedAt: z.string().optional(), // ISO
  endedAt: z.string().optional(),   // ISO
  categoryName: z.string().optional(),
  personNames: z.array(z.string()).optional(),
});

export const LogTimeEntryInput = z.object({
  /** Counts the time toward this project (exact name). Omit to infer it from a category that names a project. */
  projectName: z.string().min(1).max(200).optional(),
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  startedAt: z.string({ error: "startedAt is required (ISO datetime, e.g. 2026-10-16T09:00:00)" }),
  endedAt: z.string({ error: "endedAt is required (ISO datetime, e.g. 2026-10-16T10:00:00)" }),
  categoryName: z.string().optional(),
  notes: z.string().optional(),
  personNames: z.array(z.string()).optional(),
  /** Explicit calendar block id (or virtual recurrence-occurrence id). */
  calendarEventId: z.string().min(1).optional(),
  /** Fuzzy-matched against today's calendar blocks (warn-and-skip). */
  calendarTitle: z.string().min(1).max(200).optional(),
});

/**
 * Batch backfill: same per-entry shape as log_time_entry, 1–50 entries.
 * Validated all-or-nothing — every entry is checked before any are written.
 */
export const LogTimeEntriesInput = z.object({
  entries: z
    .array(LogTimeEntryInput)
    .min(1, "entries must contain at least 1 time entry — nothing to log")
    .max(
      50,
      "entries is limited to 50 per call — split larger backfills into multiple calls",
    ),
});

export const LogHabitInput = z.object({
  habitName: z
    .string({ error: "habitName is required" })
    .min(1, "habitName cannot be empty"),
  value: z.number().positive("value must be a positive number").optional(),
  note: z.string().optional(),
  /** A past day to log for ("I ran yesterday"). Defaults to today. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD (e.g. 2026-10-16)")
    .optional(),
});

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const AddHomeListItemsInput = z.object({
  /** Name of the Home list. Optional when there is only one list. */
  listName: z.string().min(1).max(40).optional(),
  items: z
    .string({ error: "items is required (comma separated, e.g. \"milk, eggs\")" })
    .min(1, "items cannot be empty")
    .max(2000),
});

export const SuggestPurchaseInput = z.object({
  /** Dollars, e.g. 42.1 or "42.10". */
  amount: z.union([z.number(), z.string().min(1).max(20)], {
    error: "amount is required (dollars, e.g. 42.10)",
  }),
  description: z
    .string({ error: "description is required (the shop or what it was)" })
    .min(1, "description cannot be empty")
    .max(120),
  category: z.string().max(40).optional(),
  /** Local day of the purchase. Defaults to today. */
  date: z.string().regex(YMD, "date must be YYYY-MM-DD").optional(),
});

export const SuggestPurchasesInput = z.object({
  /** Where the rows came from, e.g. "Chase statement, November". Shown in the summary. */
  source: z.string().max(80).optional(),
  purchases: z
    .array(
      z.object({
        amount: z.union([z.number(), z.string().min(1).max(20)]),
        description: z.string().min(1).max(120),
        category: z.string().max(40).optional(),
        date: z.string().regex(YMD, "date must be YYYY-MM-DD"),
      }),
      { error: "purchases is required (a list of { amount, description, date })" },
    )
    .min(1, "purchases cannot be empty")
    .max(60, "at most 60 purchases per call"),
});

export const LogWakeTimeInput = z.object({
  wakeTime: z
    .string({ error: "wakeTime is required (HH:MM, 24-hour)" })
    .regex(HHMM, "wakeTime must be HH:MM from 00:00 to 23:59"),
});

export const LogSleepInput = z.object({
  bedDate: z.string({ error: "bedDate is required (YYYY-MM-DD)" }).regex(YMD, "bedDate must be YYYY-MM-DD"),
  bedTime: z.string({ error: "bedTime is required (HH:MM)" }).regex(HHMM, "bedTime must be HH:MM from 00:00 to 23:59"),
  wakeDate: z.string({ error: "wakeDate is required (YYYY-MM-DD)" }).regex(YMD, "wakeDate must be YYYY-MM-DD"),
  wakeTime: z.string({ error: "wakeTime is required (HH:MM)" }).regex(HHMM, "wakeTime must be HH:MM from 00:00 to 23:59"),
});

const logDate = z.string().regex(YMD, "date must be YYYY-MM-DD").optional();
const logTime = z.string().regex(HHMM, "time must be HH:MM from 00:00 to 23:59").optional();

export const LogMealInput = z
  .object({
    id: z.string().regex(/^(meal|event|entry):[\w-]{1,80}$/, "id must be a meal id from GET /api/assistant/health").optional(),
    text: z.string().trim().max(120).optional(),
    date: logDate,
    time: logTime,
    meal: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional(),
    protein: z.boolean().optional(),
    vegOrFruit: z.boolean().optional(),
    ateOut: z.boolean().optional(),
  })
  .refine((v) => !v.date || v.time, { message: "Pass time with date" })
  .refine((v) => !v.id || v.time, { message: "Changing a meal needs its time (HH:MM)" });

export const LogDrinkInput = z
  .object({ drink: z.enum(["water", "coffee"]), date: logDate, time: logTime })
  .refine((v) => !v.date || v.time, { message: "Pass time with date" });

export const LogWeightInput = z.object({ pounds: z.number().min(50).max(800) });

export const ArchiveHabitInput = z
  .object({
    habitName: z.string().min(1, "habitName cannot be empty").max(200).optional(),
    habitId: z.string().min(1, "habitId cannot be empty").max(100).optional(),
    /** true brings an archived habit back instead. */
    reopen: z.boolean().optional(),
  })
  .refine((v) => v.habitName || v.habitId, { message: "habitName or habitId is required" });

export const UpdateHabitInput = z
  .object({
    habitName: z.string().min(1, "habitName cannot be empty").max(200).optional(),
    habitId: z.string().min(1, "habitId cannot be empty").max(100).optional(),
    title: z.string().trim().min(1, "title cannot be empty").max(200).optional(),
    /** In the habit's own unit: steps for a count, minutes for a timed one. */
    target: z.number().int().min(1).max(100_000).optional(),
  })
  .refine((v) => v.habitName || v.habitId, { message: "habitName or habitId is required" })
  .refine((v) => v.title !== undefined || v.target !== undefined, { message: "title or target is required" });

export const MergeHabitsInput = z
  .object({
    fromHabitName: z.string().min(1, "fromHabitName cannot be empty").max(200).optional(),
    fromHabitId: z.string().min(1, "fromHabitId cannot be empty").max(100).optional(),
    intoHabitName: z.string().min(1, "intoHabitName cannot be empty").max(200).optional(),
    intoHabitId: z.string().min(1, "intoHabitId cannot be empty").max(100).optional(),
  })
  .refine((v) => v.fromHabitName || v.fromHabitId, {
    message: "fromHabitName or fromHabitId is required (the habit to merge away)",
  })
  .refine((v) => v.intoHabitName || v.intoHabitId, {
    message: "intoHabitName or intoHabitId is required (the habit to keep)",
  });

export const CreateHabitInput = z.object({
  title: z
    .string({ error: "title is required (1–200 characters)" })
    .min(1, "title cannot be empty")
    .max(200, "title must be 200 characters or fewer"),
  cadence: z.enum(["daily", "weekdays", "weekly", "custom"]).default("daily"),
  dayPart: z.enum(["morning", "day", "evening", "anytime"]).default("anytime"),
  targetCount: z.number().int().positive().max(100000).optional(),
  goalUnit: z.enum(["check", "count", "minutes"]).default("check"),
  notes: z.string().max(2000).optional(),
  reminderTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "reminderTime must be HH:MM")
    .optional(),
});

export const AddReflectionInput = z.object({
  mood: z.number().min(1).max(5).optional(),
  note: z.string().optional(),
});

export const UpdateProjectInput = z
  .object({
    projectName: z.string().min(1).optional(),
    /** Explicit project id (wins over projectName when both are given). */
    projectId: z.string().min(1).optional(),
    /**
     * active / final_push = Now (max 3), ongoing = an area that never
     * finishes, paused = parked, exploring = idea shelf, done.
     */
    status: z
      .enum(["active", "final_push", "ongoing", "paused", "exploring", "done"], {
        error: "status must be one of: active, final_push, ongoing, paused, exploring, done",
      })
      .optional(),
    notes: z.string().optional(),
    /** Hours per week this season, in minutes. 0 clears it. */
    timeBudgetMinutes: z.number().int().min(0).max(10080).optional(),
    /** YYYY-MM-DD: the finish date for Now, the look-again date for parked. "" clears it. */
    targetDate: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "targetDate must be YYYY-MM-DD, or \"\" to clear it")
      .optional(),
  })
  .refine((v) => v.projectName || v.projectId, {
    message: "Provide projectName or projectId to identify the project to update",
  });

export const CreateProjectInput = z.object({
  name: z.string().min(1).max(200),
  intent: z.string().max(1000).optional(),
  status: z
    .enum(["active", "final_push", "ongoing", "paused", "exploring", "done"], {
      error: "status must be one of: active, final_push, ongoing, paused, exploring, done",
    })
    .optional(),
  energyType: z
    .enum(["deep", "light", "creative", "admin"], {
      error: "energyType must be one of: deep, light, creative, admin",
    })
    .optional(),
  timeBudgetMinutes: z.number().int().positive().max(10080).optional(),
  targetDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "targetDate must be YYYY-MM-DD")
    .optional(),
});

export const DeleteProjectInput = z
  .object({
    projectName: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    deleteTasks: z.boolean().default(false),
  })
  .refine((v) => v.projectName || v.projectId, {
    message: "Provide projectName or projectId",
  });

export const UpdateCalendarEventInput = z.object({
  eventId: z.string().min(1),
  title: z.string().min(1).max(200).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "startTime must be HH:MM")
    .optional(),
  endTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "endTime must be HH:MM")
    .optional(),
  notes: z.string().max(5000).optional(),
  location: z.string().max(300).optional(),
});

export const DeleteCalendarEventInput = z.object({
  eventId: z.string().min(1),
});

export const LockDayPlanInput = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
});

export const DraftDayFromTemplateInput = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
});

export const PlanDaysInput = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  days: z.coerce.number().int().min(1).max(7).optional(),
  preview: z.boolean().optional(),
});

export const FitTasksIntoDayInput = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    .optional(),
  taskIds: z.array(z.string().min(1)).min(1).max(20).optional(),
  preview: z.boolean().optional(),
});

export const ShiftRestOfDayInput = z.object({
  preview: z.boolean().optional(),
});

export const StartChallengeInput = z
  .object({
    habitName: z.string().trim().min(1).max(200).optional(),
    showUp: z.boolean().optional(),
    accountedFor: z.boolean().optional(),
    target: z.number().int().min(3).max(7).optional(),
    stop: z.boolean().optional(),
  })
  .refine((v) => v.stop === true || [Boolean(v.habitName), v.showUp === true, v.accountedFor === true].filter(Boolean).length === 1, {
    message: "give one of habitName, accountedFor: true or showUp: true, or stop: true",
  });

export const SetGoalsInput = z.object({
  goals: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        hours: z.number().min(0).max(80).optional(),
        words: z.array(z.string().trim().min(2).max(40)).max(24).optional(),
        newName: z.string().trim().min(1).max(60).optional(),
      }),
    )
    .min(1)
    .max(6),
  startsWeek: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  replace: z.boolean().optional(),
});

export const SetLowDayInput = z
  .object({
    on: z.boolean().optional(),
    step: z.enum(["shower", "coffee", "block", "walk"]).optional(),
    done: z.boolean().optional(),
  })
  .refine((v) => v.on !== undefined || v.step !== undefined, {
    message: "give on: true/false, or a step to tick",
  });

export const JoinActivityNamesInput = z
  .object({
    from: z.string().trim().min(1).max(200),
    into: z.string().trim().min(1).max(200).optional(),
    undo: z.boolean().optional(),
  })
  .refine((value) => value.undo === true || Boolean(value.into), {
    message: "into is required unless undo is true",
  });

export const DeleteTimeEntryInput = z.object({
  entryId: z.string().min(1),
});

/**
 * Every project-planning action identifies its project by projectName or
 * projectId (explicit id wins when both are given).
 */
export const projectRefFields = {
  projectName: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
};

export const projectRefRefine = {
  message: "Provide projectName or projectId to identify the project",
} as const;

export const UpdateProjectPlanInput = z
  .object({
    ...projectRefFields,
    goal: z.string().max(1000).optional(),
    whyItMatters: z.string().max(1000).optional(),
    nextMilestone: z.string().max(500).optional(),
    nextAction: z.string().max(500).optional(),
    planNotes: z.string().max(5000).optional(),
  })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const AddProjectMilestoneInput = z
  .object({ ...projectRefFields, milestone: z.string().min(1).max(500) })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const AddProjectQuestionInput = z
  .object({ ...projectRefFields, question: z.string().min(1).max(500) })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const AddProjectBlockerInput = z
  .object({ ...projectRefFields, blocker: z.string().min(1).max(500) })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const SetProjectNextActionInput = z
  .object({ ...projectRefFields, nextAction: z.string().min(1).max(500) })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const LinkTimeToProjectInput = z
  .object({
    ...projectRefFields,
    /** Time category whose unlinked entries should count toward the project (e.g. "Dash"). */
    categoryName: z.string({ error: "categoryName is required" }).min(1).max(100),
    /** Only entries on or after this day (YYYY-MM-DD). Defaults to 90 days ago. */
    since: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "since must be YYYY-MM-DD (e.g. 2026-10-16)")
      .optional(),
  })
  .refine((v) => v.projectName || v.projectId, projectRefRefine);

export const SetSeasonInput = z.object({
  /** e.g. "Before Skydio". The latest season set wins. */
  name: z.string({ error: "name is required" }).min(1).max(60),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "start must be YYYY-MM-DD"),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "end must be YYYY-MM-DD"),
});

export const SetProjectLinksInput = z.object({
  projectName: z.string().min(1).max(200).optional(),
  projectId: z.string().min(1).max(64).optional(),
  github: z.string().max(500).optional(),
  linear: z.string().max(500).optional(),
  vercel: z.string().max(500).optional(),
  slack: z.string().max(500).optional(),
  notion: z.string().max(500).optional(),
});

export const SaveTripInput = z.object({
  name: z.string().trim().min(1).max(34),
  startOn: z.string().optional(),
  endOn: z.string().optional(),
  zone: z.string().max(64).nullable().optional(),
  budgetDollars: z.number().min(0).max(1_000_000).nullable().optional(),
  remove: z.boolean().optional(),
});

export const AddPickInput = z.object({
  title: z.string().trim().min(1).max(PICK_TITLE_MAX),
  url: z.string().trim().min(1).max(2000),
  by: z.string().trim().max(80).nullable().optional(),
  minutes: z.number().int().min(1).max(600).nullable().optional(),
  kind: z.enum(["watch", "read"]).optional(),
  topic: z.enum(PICK_TOPIC_KEYS).optional(),
});

export const SavePlaceInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    address: z.string().trim().max(200).nullable().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    radius: z.number().min(100).max(400).optional(),
    notes: z.string().max(1000).nullable().optional(),
    startsLabel: z.string().max(120).nullable().optional(),
    watch: z.boolean().optional(),
  })
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), {
    message: "Pass latitude and longitude together",
  });

export const AnswerStopInput = z.object({
  id: z.string().min(1).max(80),
  answer: z.enum(["confirm", "skip", "undo"]),
  name: z.string().trim().min(1).max(60).optional(),
});

export const SetJobSwitchInput = z.object({
  from: z.string().trim().min(1).max(60).optional(),
  to: z.string().trim().min(1).max(60).optional(),
  lastDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "lastDay must be YYYY-MM-DD").optional(),
  startDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "startDay must be YYYY-MM-DD").optional(),
  clear: z.boolean().optional(),
});
export const LogProjectTalkInput = z
  .object({
    projectName: z.string().min(1).max(200).optional(),
    projectId: z.string().min(1).max(64).optional(),
    who: z.string().trim().min(1).max(80).optional(),
    learned: z.string().max(300).optional(),
    perWeek: z.number().int().min(0).max(10).optional(),
  })
  .refine((input) => input.who !== undefined || input.perWeek !== undefined, { message: "Give who, perWeek, or both." });

export const SetProjectTimelineInput = z.object({
  projectName: z.string().min(1).max(200).optional(),
  projectId: z.string().min(1).max(64).optional(),
  stages: z
    .array(z.object({ name: z.string().trim().min(1).max(60), start: z.string().max(10), end: z.string().max(10) }))
    .max(8),
});

export const SetProjectWorkInput = z.object({
  projectName: z.string().min(1).max(200).optional(),
  projectId: z.string().min(1).max(64).optional(),
  work: z.boolean().optional(),
  area: z.enum(TASK_AREAS).optional(),
}).refine((input) => input.area !== undefined || input.work !== undefined, { message: "Give area or work." });

export const CreateRolodexPersonInput = z.object({
  displayName: z.string().min(1).max(200),
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  relationshipType: z.string().optional(),
  organization: z.string().max(200).optional(),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "birthday must be YYYY-MM-DD (e.g. 1990-05-14)")
    .optional(),
  notes: z.string().max(5000).optional(),
});

export const UpdateRolodexPersonInput = z.object({
  personName: z.string().min(1),
  notes: z.string().max(5000).optional(),
  relationshipType: z.string().optional(),
  organization: z.string().max(200).optional(),
  giftIdeas: z.array(z.string()).optional(),
  communicationNotes: z.string().max(2000).optional(),
});

export const AddRolodexInteractionInput = z.object({
  personName: z.string().min(1),
  title: z.string().min(1).max(300),
  body: z.string().max(5000).optional(),
  followUpNeeded: z.boolean().optional(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "followUpDate must be YYYY-MM-DD (e.g. 2026-10-20)")
    .optional(),
});

export const AddPersonFollowupInput = z.object({
  personName: z.string().min(1),
  title: z.string().min(1).max(300),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "followUpDate must be YYYY-MM-DD (e.g. 2026-10-20)")
    .optional(),
});

export const AddGiftIdeaInput = z.object({
  personName: z.string().min(1),
  idea: z.string().min(1).max(300),
});

export const SetKeepInTouchInput = z.object({
  personName: z.string().min(1),
  /** How often to be in touch, in days (1-365). null turns it off. */
  days: z.number().int().min(1).max(365).nullable(),
});

export const RelinkPeopleInput = z.object({
  /** How far back to scan, in days (default 30, max 120). */
  days: z.number().int().min(1).max(120).default(30),
  /** true: only report what would be linked; nothing is written. */
  preview: z.boolean().default(false),
});

export const AddGiftToListInput = z.object({
  occasion: z.string().trim().min(1).max(80),
  personName: z.string().min(1),
  idea: z.string().trim().min(1).max(200),
  /** Estimated price in cents. */
  priceCents: z.number().int().min(1).max(10_000_000).optional(),
});

export const UpdateGiftInput = z.object({
  giftId: z.string().min(1),
  status: z.enum(["idea", "bought"]).optional(),
  priceCents: z.number().int().min(1).max(10_000_000).nullable().optional(),
  idea: z.string().trim().min(1).max(200).optional(),
});

// ── Action → input schema map ──────────────────────────────────────────────
// Exported so the MCP wrapper (and any future API surface) can reuse the
// same input contracts as the HTTP preview/execute endpoints.

export const ACTION_INPUT_SCHEMAS: Record<string, z.ZodTypeAny> = {
  create_task: CreateTaskInput,
  complete_task: CompleteTaskInput,
  update_task: UpdateTaskInput,
  tidy_tasks: TidyTasksInput,
  create_calendar_block: CreateCalendarBlockInput,
  update_calendar_event: UpdateCalendarEventInput,
  delete_calendar_event: DeleteCalendarEventInput,
  start_timer: StartTimerInput,
  stop_timer: StopTimerInput,
  swap_timer: SwapTimerInput,
  edit_time_entry: EditTimeEntryInput,
  log_time_entry: LogTimeEntryInput,
  log_time_entries: LogTimeEntriesInput,
  delete_time_entry: DeleteTimeEntryInput,
  log_habit: LogHabitInput,
  add_home_list_items: AddHomeListItemsInput,
  log_wake_time: LogWakeTimeInput,
  lock_day_plan: LockDayPlanInput,
  draft_day_from_template: DraftDayFromTemplateInput,
  plan_days: PlanDaysInput,
  fit_tasks_into_day: FitTasksIntoDayInput,
  shift_rest_of_day: ShiftRestOfDayInput,
  join_activity_names: JoinActivityNamesInput,
  start_challenge: StartChallengeInput,
  set_goals: SetGoalsInput,
  set_low_day: SetLowDayInput,
  log_sleep: LogSleepInput,
  log_meal: LogMealInput,
  log_drink: LogDrinkInput,
  log_weight: LogWeightInput,
  suggest_purchase: SuggestPurchaseInput,
  suggest_purchases: SuggestPurchasesInput,
  create_habit: CreateHabitInput,
  archive_habit: ArchiveHabitInput,
  update_habit: UpdateHabitInput,
  merge_habits: MergeHabitsInput,
  add_reflection: AddReflectionInput,
  update_project: UpdateProjectInput,
  create_project: CreateProjectInput,
  delete_project: DeleteProjectInput,
  update_project_plan: UpdateProjectPlanInput,
  add_project_milestone: AddProjectMilestoneInput,
  add_project_question: AddProjectQuestionInput,
  add_project_blocker: AddProjectBlockerInput,
  set_project_next_action: SetProjectNextActionInput,
  link_time_to_project: LinkTimeToProjectInput,
  set_season: SetSeasonInput,
  set_project_links: SetProjectLinksInput,
  log_project_talk: LogProjectTalkInput,
  set_project_timeline: SetProjectTimelineInput,
  set_project_work: SetProjectWorkInput,
  set_job_switch: SetJobSwitchInput,
  save_trip: SaveTripInput,
  add_pick: AddPickInput,
  save_place: SavePlaceInput,
  answer_stop: AnswerStopInput,
  create_rolodex_person: CreateRolodexPersonInput,
  update_rolodex_person: UpdateRolodexPersonInput,
  add_rolodex_interaction: AddRolodexInteractionInput,
  add_person_followup: AddPersonFollowupInput,
  add_gift_idea: AddGiftIdeaInput,
  set_keep_in_touch: SetKeepInTouchInput,
  relink_people: RelinkPeopleInput,
  add_gift_to_list: AddGiftToListInput,
  update_gift: UpdateGiftInput,
};

// ── Name resolvers (read-only) ────────────────────────────────────────────
// Consistent policy for every name lookup across actions:
//   - exact (case-insensitive) match wins;
//   - a single close (substring) match is NEVER picked silently — optional
//     links warn-and-skip with a suggestion, required names fail with a
//     "did you mean …?" error;
//   - zero or ambiguous matches never guess: required names fail listing
//     candidates, optional links warn-and-skip.
