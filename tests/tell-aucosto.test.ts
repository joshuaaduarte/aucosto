import { describe, expect, it } from "vitest";
import { buildTellMessage, clockLabel, isTellRow, toTellRows, type TellContext, type TellItem } from "@/lib/tell-aucosto";

const ctx: TellContext = {
  today: "2027-01-05",
  nowTime: "21:00",
  weekday: "Tuesday",
  habits: ["🧘 Meditate", "Journal", "Stretch"],
  lists: ["Groceries", "Costco"],
  loggedToday: [{ title: "Drive to Work", start: "08:10", end: "08:32" }],
  runningTimer: null,
  finance: true,
};

function item(partial: Partial<TellItem>): TellItem {
  return {
    kind: "time",
    title: null,
    date: null,
    start: null,
    end: null,
    category: null,
    habit: null,
    lane: null,
    dueOn: null,
    items: null,
    list: null,
    amount: null,
    note: null,
    ...partial,
  };
}

describe("toTellRows", () => {
  it("turns a time item into a log_time_entry with local ISO times", () => {
    const { rows, skipped } = toTellRows(
      { items: [item({ title: "Walk Arlo", start: "7:10", end: "07:30", category: "Arlo" })], unclear: null },
      ctx,
    );
    expect(skipped).toEqual([]);
    expect(rows[0]).toMatchObject({
      action: "log_time_entry",
      input: { title: "Walk Arlo", startedAt: "2027-01-05T07:10:00", endedAt: "2027-01-05T07:30:00", categoryName: "Arlo" },
      label: "Walk Arlo · 7:10 AM–7:30 AM",
    });
  });

  it("drops time with no times, backwards times, or still in the future", () => {
    const { rows, skipped } = toTellRows(
      {
        items: [
          item({ title: "Dash" }),
          item({ title: "Gym", start: "18:00", end: "17:00" }),
          item({ title: "Dinner", start: "21:00", end: "22:00" }),
          item({ title: "Tomorrow", date: "2027-01-06", start: "08:00", end: "09:00" }),
        ],
        unclear: null,
      },
      ctx,
    );
    expect(rows).toEqual([]);
    expect(skipped).toHaveLength(4);
  });

  it("matches habits by name (emoji titles too) and skips unknown ones", () => {
    const { rows, skipped } = toTellRows(
      { items: [item({ kind: "habit", habit: "meditate" }), item({ kind: "habit", habit: "Journal", date: "2027-01-04" }), item({ kind: "habit", habit: "Run" })], unclear: null },
      ctx,
    );
    expect(rows.map((r) => r.input)).toEqual([{ habitName: "🧘 Meditate" }, { habitName: "Journal", date: "2027-01-04" }]);
    expect(skipped[0]).toMatch(/Run/);
  });

  it("files tasks in next unless told today", () => {
    const { rows } = toTellRows(
      { items: [item({ kind: "task", title: "Call the landlord" }), item({ kind: "task", title: "Pay rent", lane: "today", dueOn: "2027-01-06" })], unclear: null },
      ctx,
    );
    expect(rows[0]!.input).toEqual({ title: "Call the landlord", bucket: "next" });
    expect(rows[1]!.input).toEqual({ title: "Pay rent", bucket: "today", dueOn: "2027-01-06" });
  });

  it("sends list items to the named list, else the first", () => {
    const { rows } = toTellRows(
      { items: [item({ kind: "list", items: "milk, eggs" }), item({ kind: "list", items: "paper towels", list: "costco" })], unclear: null },
      ctx,
    );
    expect(rows.map((r) => r.input)).toEqual([
      { items: "milk, eggs", listName: "Groceries" },
      { items: "paper towels", listName: "Costco" },
    ]);
  });

  it("only suggests purchases when Money is visible, with a real amount", () => {
    const reply = { items: [item({ kind: "purchase", title: "Blue Bottle", amount: 6.5 }), item({ kind: "purchase", title: "Gas" })], unclear: null };
    const shown = toTellRows(reply, ctx);
    expect(shown.rows).toHaveLength(1);
    expect(shown.rows[0]).toMatchObject({ action: "suggest_purchase", input: { amount: 6.5, description: "Blue Bottle" } });
    expect(toTellRows(reply, { ...ctx, finance: false }).rows).toEqual([]);
  });
});

describe("isTellRow", () => {
  it("accepts only the Tell actions with an object input", () => {
    expect(isTellRow({ action: "log_habit", input: { habitName: "Journal" } })).toBe(true);
    expect(isTellRow({ action: "finance_write", input: {} })).toBe(false);
    expect(isTellRow({ action: "create_task", input: [] })).toBe(false);
    expect(isTellRow(null)).toBe(false);
  });
});

describe("prompt bits", () => {
  it("puts context before the note", () => {
    const message = buildTellMessage("did journal", ctx);
    expect(message).toContain("Habits: 🧘 Meditate, Journal, Stretch.");
    expect(message).toContain("- Drive to Work 08:10–08:32");
    expect(message.trim().endsWith("did journal")).toBe(true);
  });

  it("formats clock labels", () => {
    expect(clockLabel("00:05")).toBe("12:05 AM");
    expect(clockLabel("12:00")).toBe("12:00 PM");
    expect(clockLabel("19:45")).toBe("7:45 PM");
  });
});
