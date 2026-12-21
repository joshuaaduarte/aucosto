// "Tell Aucosto": a few plain words ("walked Arlo 20 min, Dash till 7,
// skipped stretch, need milk") read by Claude into rows the owner confirms
// on one card. This file is the pure half: the shape the model must answer
// in, the prompt, and the rules that turn its answer into assistant actions
// (the same audited actions agents use), dropping anything that doesn't fit.
// Nothing here talks to the network or the database.

import { z } from "zod";

/** What one thing the person said becomes. Flat so it suits structured outputs. */
export const TellItemSchema = z.object({
  kind: z.enum(["time", "habit", "task", "list", "purchase"]),
  /** time: what was done · task: the task · purchase: shop or what it was. */
  title: z.string().nullable(),
  /** time / habit / purchase: local day, YYYY-MM-DD. */
  date: z.string().nullable(),
  /** time: local start, HH:MM (24h). */
  start: z.string().nullable(),
  /** time: local end, HH:MM (24h). */
  end: z.string().nullable(),
  /** time: a category name (work, exercise, Arlo, commute, …). */
  category: z.string().nullable(),
  /** habit: one of the habit names given. */
  habit: z.string().nullable(),
  /** task: today | next | later. */
  lane: z.enum(["today", "next", "later"]).nullable(),
  /** task: deadline, YYYY-MM-DD. */
  dueOn: z.string().nullable(),
  /** list: the items, comma separated. */
  items: z.string().nullable(),
  /** list: one of the list names given. */
  list: z.string().nullable(),
  /** purchase: dollars. */
  amount: z.number().nullable(),
  /** Anything worth keeping that doesn't fit a field. */
  note: z.string().nullable(),
});
export type TellItem = z.infer<typeof TellItemSchema>;

export const TellReplySchema = z.object({
  items: z.array(TellItemSchema),
  /** One short line when something was unclear or left out, else null. */
  unclear: z.string().nullable(),
});
export type TellReply = z.infer<typeof TellReplySchema>;

export type TellContext = {
  /** Local "now" as YYYY-MM-DD and HH:MM. */
  today: string;
  nowTime: string;
  weekday: string;
  habits: string[];
  lists: string[];
  /** Time already logged today, so the model doesn't log it twice. */
  loggedToday: Array<{ title: string; start: string; end: string | null }>;
  runningTimer: string | null;
  /** Money suggestions only when finance is visible to this person. */
  finance: boolean;
};

/** Actions Tell Aucosto may write. Each is low or medium risk and undoable. */
export const TELL_ACTIONS = ["log_time_entry", "log_habit", "create_task", "add_home_list_items", "suggest_purchase"] as const;
export type TellAction = (typeof TELL_ACTIONS)[number];

export type TellRow = {
  id: string;
  action: TellAction;
  input: Record<string, unknown>;
  /** What the card shows: "Walk Arlo · 7:10–7:30 AM". */
  label: string;
  emoji: string;
};

export const TELL_SYSTEM_PROMPT = `You turn a short note from Josh into entries for Aucosto, his personal day app.
Return only what he actually said. Never invent times, amounts or tasks. If he gives a duration but no clock time, place it ending at the current time (or just before the time he mentions next). If he says "this morning" or "after lunch" without times, use a sensible guess and say so in "unclear".
Kinds:
- time: something he did, with date, start and end (HH:MM, 24h, local). Use a short title in his words ("Walk Arlo", "Dash"). Skip anything already logged today at the same time, and skip the running timer.
- habit: he did one of the listed habits. Use the exact habit name. A skipped habit is not an entry.
- task: something to do later. lane today only if he says today; else next.
- list: things to buy or add to a household list ("need milk and eggs"). Use a listed list name or null.
- purchase: money he spent, only when money is allowed. Amount in dollars.
Set every field that doesn't apply to null. If nothing fits, return an empty items list and say why in "unclear".`;

/** The user turn: the context first, then his words. */
export function buildTellMessage(text: string, ctx: TellContext): string {
  const logged = ctx.loggedToday.length
    ? ctx.loggedToday.map((e) => `- ${e.title} ${e.start}–${e.end ?? "now"}`).join("\n")
    : "- nothing yet";
  return [
    `Now: ${ctx.weekday} ${ctx.today} ${ctx.nowTime} (local).`,
    `Running timer: ${ctx.runningTimer ?? "none"}.`,
    `Habits: ${ctx.habits.length ? ctx.habits.join(", ") : "none"}.`,
    `Lists: ${ctx.lists.length ? ctx.lists.join(", ") : "none"}.`,
    `Money entries allowed: ${ctx.finance ? "yes" : "no"}.`,
    `Already logged today:\n${logged}`,
    "",
    `His note:\n${text.trim()}`,
  ].join("\n");
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function clean(value: string | null | undefined, max: number): string | null {
  const trimmed = (value ?? "").replace(/\s+/g, " ").trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function hm(value: string | null): string | null {
  const match = value ? HM.exec(value.trim()) : null;
  return match ? `${match[1]!.padStart(2, "0")}:${match[2]}` : null;
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
}

/** "19:05" → "7:05 PM". */
export function clockLabel(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const suffix = h! >= 12 ? "PM" : "AM";
  const hour = h! % 12 === 0 ? 12 : h! % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

function sameName(options: string[], wanted: string | null): string | null {
  if (!wanted) return null;
  const key = wanted.trim().toLowerCase();
  return options.find((o) => o.toLowerCase() === key) ?? options.find((o) => o.toLowerCase().includes(key) || key.includes(o.toLowerCase())) ?? null;
}

function dayOr(value: string | null, fallback: string): string {
  return value && YMD.test(value) ? value : fallback;
}

/**
 * The model's answer → rows for the card. Anything that can't be written
 * safely (no times, end before start, a time in the future, an unknown habit,
 * money when money is hidden) is dropped and named in `skipped`.
 */
export function toTellRows(reply: TellReply, ctx: TellContext): { rows: TellRow[]; skipped: string[] } {
  const rows: TellRow[] = [];
  const skipped: string[] = [];
  const nowMinutes = minutesOf(ctx.nowTime);

  reply.items.slice(0, 20).forEach((item, index) => {
    const id = `t${index}`;
    const title = clean(item.title, 200);
    const note = clean(item.note, 500);
    switch (item.kind) {
      case "time": {
        const date = dayOr(item.date, ctx.today);
        const start = hm(item.start);
        const end = hm(item.end);
        if (!title || !start || !end) {
          skipped.push(`${title ?? "Time"}: no clear start and end`);
          return;
        }
        if (minutesOf(end) <= minutesOf(start)) {
          skipped.push(`${title}: ends before it starts`);
          return;
        }
        if (date > ctx.today || (date === ctx.today && minutesOf(end) > nowMinutes + 5)) {
          skipped.push(`${title}: hasn't happened yet`);
          return;
        }
        const input: Record<string, unknown> = { title, startedAt: `${date}T${start}:00`, endedAt: `${date}T${end}:00` };
        const category = clean(item.category, 60);
        if (category) input.categoryName = category;
        if (note) input.notes = note;
        const day = date === ctx.today ? "" : ` · ${date}`;
        rows.push({ id, action: "log_time_entry", input, emoji: "⏱️", label: `${title} · ${clockLabel(start)}–${clockLabel(end)}${day}` });
        return;
      }
      case "habit": {
        const habit = sameName(ctx.habits, item.habit ?? title);
        if (!habit) {
          skipped.push(`${item.habit ?? title ?? "Habit"}: no habit by that name`);
          return;
        }
        const date = dayOr(item.date, ctx.today);
        if (date > ctx.today) {
          skipped.push(`${habit}: that day hasn't come yet`);
          return;
        }
        const input: Record<string, unknown> = { habitName: habit };
        if (date !== ctx.today) input.date = date;
        if (note) input.note = note;
        rows.push({ id, action: "log_habit", input, emoji: "✅", label: `${habit} done${date === ctx.today ? "" : ` · ${date}`}` });
        return;
      }
      case "task": {
        if (!title) return;
        const input: Record<string, unknown> = { title, bucket: item.lane ?? "next" };
        if (item.dueOn && YMD.test(item.dueOn)) input.dueOn = item.dueOn;
        if (note) input.notes = note;
        const due = typeof input.dueOn === "string" ? ` · due ${input.dueOn}` : "";
        rows.push({ id, action: "create_task", input, emoji: "☑️", label: `${title}${input.bucket === "today" ? " · today" : ""}${due}` });
        return;
      }
      case "list": {
        const items = clean(item.items ?? title, 2000);
        if (!items) return;
        if (ctx.lists.length === 0) {
          skipped.push(`${items}: no Home list yet`);
          return;
        }
        // An unnamed or unknown list goes to the first one (the shopping list).
        const listName = sameName(ctx.lists, item.list) ?? ctx.lists[0]!;
        rows.push({ id, action: "add_home_list_items", input: { items, listName }, emoji: "🛒", label: `${items} → ${listName}` });
        return;
      }
      case "purchase": {
        if (!ctx.finance) {
          skipped.push(`${title ?? "Purchase"}: Money is hidden`);
          return;
        }
        const amount = item.amount;
        if (!title || amount == null || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
          skipped.push(`${title ?? "Purchase"}: no clear amount`);
          return;
        }
        const date = dayOr(item.date, ctx.today);
        const input: Record<string, unknown> = { amount: Math.round(amount * 100) / 100, description: title.slice(0, 120) };
        if (date !== ctx.today) input.date = date;
        const category = clean(item.category, 40);
        if (category) input.category = category;
        rows.push({ id, action: "suggest_purchase", input, emoji: "💵", label: `$${(input.amount as number).toFixed(2)} ${title} · to Needs you` });
        return;
      }
    }
  });

  return { rows, skipped };
}

/** Server-side check on rows coming back from the card: only Tell actions, plain objects. */
export function isTellRow(value: unknown): value is Pick<TellRow, "action" | "input"> {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.action === "string" &&
    (TELL_ACTIONS as readonly string[]).includes(row.action) &&
    typeof row.input === "object" &&
    row.input !== null &&
    !Array.isArray(row.input)
  );
}
