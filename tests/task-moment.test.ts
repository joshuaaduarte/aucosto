import { describe, expect, it } from "vitest";
import {
  blockMode,
  momentLine,
  placeKind,
  rankForMoment,
  shopServes,
  taskNeed,
  waitReason,
  waitingLine,
  type Moment,
  type MomentTask,
} from "@/lib/task-moment";
import { parseForecast, roughSpot, weatherAt } from "@/lib/weather";

// Jan 4 2027 is a Monday.
const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute);
const moment = (now: Date, rest: Partial<Moment> = {}): Moment => ({
  now,
  place: null,
  weather: null,
  dayOff: false,
  away: false,
  block: null,
  nextBlock: null,
  ...rest,
});
const task = (id: string, title: string, area: MomentTask["area"], rest: Partial<MomentTask> = {}): MomentTask => ({
  id,
  title,
  area,
  lane: "next",
  status: "ready",
  minutes: null,
  ...rest,
});

const spec = task("spec", "Review each process spec sheet", "work");
const dash = task("dash", "Define the next milestone for Dash with Troy", "dash");
const groceries = task("groceries", "Get groceries for the week", "home");
const oil = task("oil", "Take the Kia in for an oil change", "home");
const moto = task("moto", "Change the oil on the motorcycle", "personal");
const gifts = task("gifts", "Make the family gift list with Ana", "home");
const shelves = task("shelves", "Build shelves in loft for journals", "home");
const parents = task("parents", "Call parents weekly", "home");
const all = [spec, dash, groceries, oil, moto, gifts, shelves, parents];
const ids = (m: Moment, limit = 3) => rankForMoment(all, m, limit).picks.map((pick) => pick.id);

const home = { name: "Home", kind: "home" as const };
const work = { name: "Work", kind: "work" as const };
const dry = { temp: 61, rainChance: 5, daylight: true };

describe("what a task needs", () => {
  it("reads it from the words", () => {
    expect(taskNeed(groceries)).toBe("shop");
    expect(taskNeed(oil)).toBe("service");
    expect(taskNeed(moto)).toBe("outdoors");
    expect(taskNeed(gifts)).toBe("desk");
    expect(taskNeed(shelves)).toBe("house");
    expect(taskNeed(parents)).toBe("call");
    expect(taskNeed(task("a", "Create inventory system for tech and groceries", "home"))).toBe("any");
    expect(taskNeed(task("b", "Build plant growth monitor", "personal"))).toBe("house");
    expect(taskNeed(task("c", "Fix project detail task tab", "personal", { projectName: "Aucosto" }))).toBe("desk");
    expect(taskNeed(task("d", "Plant cool-season crops", "home"))).toBe("outdoors");
  });
});

describe("the same list at different moments", () => {
  it("leads with Dash before work", () => {
    expect(ids(moment(at(4, 6), { place: home }))[0]).toBe("dash");
  });

  it("leads with the job at work, and holds everything but calls", () => {
    const ranked = rankForMoment(all, moment(at(4, 10), { place: work, weather: dry }), 8);
    expect(ranked.picks.map((pick) => pick.id)).toEqual(["spec", "parents"]);
    expect(ranked.picks[0]!.why).toContain("You're at Work");
  });

  it("drops the job in the evening and leans toward home", () => {
    const evening = ids(moment(at(4, 18, 30), { place: home }), 8);
    expect(evening).not.toContain("spec");
    expect(evening.slice(0, 3)).toEqual(["shelves", "groceries", "parents"]);
  });

  it("brings up groceries at a grocery store, not at a gas station or the wrong shop", () => {
    const store = (name: string, startsLabel: string) => ({ name, startsLabel, kind: placeKind({ name, startsLabel }) });
    const picks = rankForMoment(all, moment(at(9, 11), { place: store("Trader Joe's", "Grocery shopping") })).picks;
    expect(picks[0]).toMatchObject({ id: "groceries", why: expect.stringContaining("You're at Trader Joe's") });
    expect(ids(moment(at(9, 11), { place: store("Costco Newark", "Gas") }))[0]).not.toBe("groceries");
  });

  it("offers the motorcycle only dry and in daylight", () => {
    const saturday = at(9, 14);
    expect(ids(moment(saturday, { place: home, weather: dry }))).toContain("moto");
    expect(waitReason(moto, moment(saturday, { weather: { ...dry, rainChance: 70 } }))).toBe("dry");
    expect(waitReason(moto, moment(saturday, { weather: { ...dry, temp: 34 } }))).toBe("dry");
    expect(waitReason(moto, moment(at(9, 18), { weather: { ...dry, daylight: false } }))).toBe("light");
    // No forecast: the clock decides.
    expect(waitReason(moto, moment(saturday))).toBeNull();
    expect(waitReason(moto, moment(at(9, 19)))).toBe("light");
  });

  it("has nothing at bedtime except what's due", () => {
    expect(ids(moment(at(4, 21)))).toEqual([]);
    const due = { ...gifts, dueOn: "2027-01-04" };
    expect(rankForMoment([due, spec], moment(at(4, 21))).picks.map((pick) => pick.id)).toEqual(["gifts"]);
  });

  it("waits on the house while away, and on work on a trip or rest day", () => {
    const trip = moment(at(5, 10), { away: true, dayOff: true });
    expect(waitReason(shelves, trip)).toBe("house");
    expect(waitReason(spec, trip)).toBe("work");
  });
});

describe("deadlines", () => {
  it("lets a job task through after hours when due or just missed, not weeks later", () => {
    const evening = moment(at(4, 18));
    expect(waitReason({ ...spec, dueOn: "2027-01-04" }, evening)).toBeNull();
    expect(waitReason({ ...spec, dueOn: "2027-01-02" }, evening)).toBeNull();
    expect(waitReason({ ...spec, dueOn: "2026-12-11" }, evening)).toBe("work");
  });

  it("can't open a shop or make calls polite at 6 AM", () => {
    expect(waitReason({ ...groceries, dueOn: "2027-01-04" }, moment(at(4, 6)))).toBe("shops");
    expect(waitReason({ ...parents, dueOn: "2027-01-04" }, moment(at(4, 6)))).toBe("calls");
  });
});

describe("the plan", () => {
  const block = (title: string, rest: object = {}) => ({ title, startsAt: at(9, 9), endsAt: at(9, 11), ...rest });

  it("follows the block that's on", () => {
    const inDash = moment(at(9, 9, 30), { block: block("Morning Dash", { area: "dash" }) });
    expect(ids(inDash)).toEqual(["dash"]);
    const planned = moment(at(9, 9, 30), { block: block("Gift list", { taskId: "gifts" }) });
    expect(ids(planned)).toEqual(["gifts"]);
  });

  it("stays quiet during anything else, unless the block is for tasks", () => {
    expect(blockMode(block("New Year's Day with Ana's family"))).toBe("busy");
    expect(ids(moment(at(9, 9, 30), { block: block("Mass") }))).toEqual([]);
    expect(blockMode(block("Errands"))).toBe("open");
    expect(ids(moment(at(9, 9, 30), { block: block("Errands") })).length).toBeGreaterThan(0);
  });

  it("only offers short things in a short gap", () => {
    const gap = moment(at(9, 8, 45), { nextBlock: block("Mass") });
    expect(waitReason(gifts, gap)).toBe("longer");
    const quick = { ...gifts, minutes: 10 };
    expect(rankForMoment([quick], gap).picks[0]!.why).toContain("Fits before Mass at 9:00 AM");
  });

  it("leaves a task planned for later today alone", () => {
    expect(waitReason({ ...gifts, plannedLater: true }, moment(at(9, 10)))).toBe("later");
  });
});

describe("the words beside it", () => {
  it("says what it was based on and what's waiting", () => {
    expect(momentLine(moment(at(9, 10), { place: home, weather: dry, nextBlock: { title: "Lunch", startsAt: at(9, 11, 30), endsAt: at(9, 12) } }))).toBe(
      "At Home · 61° and dry · 1h 30m until Lunch",
    );
    expect(momentLine(moment(at(9, 10)))).toBe("");
    expect(waitingLine(rankForMoment([spec, { ...spec, id: "s2" }, moto], moment(at(9, 19))).waiting)).toBe(
      "Waiting: 2 for work hours, 1 for daylight",
    );
    expect(waitingLine([])).toBeNull();
  });

  it("knows kinds of places", () => {
    expect(placeKind({ name: "Skydio" }, ["Skydio"])).toBe("work");
    expect(placeKind({ name: "Work" })).toBe("work");
    expect(placeKind({ name: "Ana's Family Home" })).toBe("other");
    expect(shopServes({ name: "Target", startsLabel: "Errands" }, "Buy men's toiletries")).toBe(true);
    expect(shopServes({ name: "Costco Newark", startsLabel: "Gas" }, "Return the heater to Costco")).toBe(true);
  });
});

describe("the forecast", () => {
  const start = at(9, 13).getTime() / 1000;
  const body = {
    hourly: {
      time: [start, start + 3600, start + 7200],
      temperature_2m: [58.6, 57, 55],
      precipitation_probability: [10, 60, 0],
      is_day: [1, 1, 0],
    },
  };

  it("reads the hour it is, with the rain of the next two", () => {
    const forecast = parseForecast(body)!;
    expect(weatherAt(forecast, at(9, 13, 40))).toEqual({ temp: 59, rainChance: 60, daylight: true });
    expect(weatherAt(forecast, at(9, 15, 10))).toEqual({ temp: 55, rainChance: 0, daylight: false });
    expect(weatherAt(forecast, at(9, 20))).toBeNull();
  });

  it("turns anything else into nothing", () => {
    expect(parseForecast({ error: true })).toBeNull();
    expect(parseForecast(null)).toBeNull();
  });

  it("sends a rough spot only", () => {
    expect(roughSpot({ latitude: 37.5483, longitude: -121.9886 })).toEqual({ latitude: 37.5, longitude: -122 });
  });
});
