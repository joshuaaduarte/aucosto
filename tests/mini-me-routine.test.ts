import { describe, expect, it } from "vitest";
import { deriveFocus, deriveWorkshop, doneMoments, PARTS_PER_HABIT, PARTS_PER_TASK, wornFit } from "@/lib/mini-me-focus";
import { roomPieces, NO_SLIPS } from "@/lib/mini-me-look";
import { activityForTimer, freeTimeLoop, isOnTheRoad, isSleepTime, planRoutine, type RoutineInput } from "@/lib/mini-me-routine";

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

const base = (over: Partial<RoutineInput> = {}): RoutineInput => ({
  now: at(14),
  timer: null,
  appOpen: null,
  stage: 1,
  built: { printer: true, woodshop: true },
  owned: { beanBag: true },
  unlocks: { bed: true, arlo: true },
  ...over,
});

describe("mini me routine", () => {
  it("a watched app open has him scrolling on his bed, and he stays put", () => {
    const r = planRoutine(base({ appOpen: "Instagram", timer: { label: "Dash", category: "work" } }));
    expect(r.now.key).toBe("scrolling");
    expect(r.now.station).toBe("bedside");
    expect(r.now.label).toBe("Scrolling Instagram");
    expect(r.live).toBe(true);
    expect(r.cycle).toHaveLength(1);
  });

  it("a running timer puts him at the matching station", () => {
    const ctx = base();
    expect(activityForTimer({ label: "Dash", category: "work" }, ctx)).toBe("working");
    expect(activityForTimer({ label: "Print drone arm", category: null }, ctx)).toBe("printing");
    expect(activityForTimer({ label: "Sand the shelf", category: "diy" }, ctx)).toBe("woodworking");
    expect(activityForTimer({ label: "Read", category: "reading" }, ctx)).toBe("reading");
    expect(activityForTimer({ label: "Workout", category: "exercise" }, ctx)).toBe("jogging");
    expect(activityForTimer({ label: "Stretch", category: "exercise" }, ctx)).toBe("stretching");
    const r = planRoutine(base({ timer: { label: "Dash", category: "work" } }));
    expect(r.now.label).toBe("Working on Dash at his desk");
    expect(r.reason).toBe("Your Dash timer is running");
  });

  it("falls back when a station isn't built", () => {
    const ctx = base({ built: { printer: false, woodshop: false } });
    expect(activityForTimer({ label: "3D print", category: null }, ctx)).toBe("working");
    expect(activityForTimer({ label: "woodworking", category: null }, ctx)).toBe("tinkering");
  });

  it("sleeps from 9:30 PM to 4:30 AM, on the rug before the bed unlocks", () => {
    expect(isSleepTime(at(21, 29))).toBe(false);
    expect(isSleepTime(at(21, 30))).toBe(true);
    expect(isSleepTime(at(4, 29))).toBe(true);
    expect(isSleepTime(at(4, 30))).toBe(false);
    expect(planRoutine(base({ now: at(23) })).now).toMatchObject({ key: "sleeping", station: "bed" });
    expect(planRoutine(base({ now: at(23), unlocks: { bed: false, arlo: false } })).now.station).toBe("center");
  });

  it("free time loops through what he has, by time of day", () => {
    const day = freeTimeLoop(at(14, 0), 1, base());
    expect(day).toEqual(["working", "printing", "working", "woodworking"]);
    const morning = freeTimeLoop(at(7, 0), 1, base({ unlocks: { bed: true, arlo: false } }));
    expect(morning).not.toContain("arlo");
    const bare = freeTimeLoop(at(18, 0), 1, base({ built: { printer: false, woodshop: false }, unlocks: { bed: false, arlo: false } }));
    expect(bare).toEqual(["tinkering", "reading"]);
  });

  it("phone time adds scrolling breaks, more as it piles up", () => {
    const count = (stage: number) => freeTimeLoop(at(14), stage, base()).filter((k) => k === "scrolling").length;
    expect(count(1)).toBe(0);
    expect(count(2)).toBe(1);
    expect(count(3)).toBe(2);
    expect(count(4)).toBe(4);
  });

  it("says hi first when bright, but leads with a real activity", () => {
    const r = planRoutine(base({ stage: 0 }));
    expect(r.cycle[0]?.key).toBe("waving");
    expect(r.now.key).not.toBe("waving");
    expect(r.live).toBe(false);
  });
});

describe("mini me building", () => {
  it("tasks and habits earn parts", () => {
    const view = deriveFocus({ now: at(14), entries: [], apps: [], purchases: [], done: { tasks: 5, habits: 3 } });
    expect(view.partsFromDone).toBe(5 * PARTS_PER_TASK + 3 * PARTS_PER_HABIT);
    expect(view.parts).toBe(13);
    expect(view.shop.find((s) => s.key === "printer")).toMatchObject({ kind: "station", affordable: false });
  });

  it("counts each task once and each habit once a day", () => {
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const m = doneMoments(
      [
        { refId: "t1", at: at(9) },
        { refId: "t1", at: at(10) },
        { refId: "t2", at: at(11) },
      ],
      [
        { refId: "h1", at: at(9) },
        { refId: "h1", at: at(12) },
        { refId: "h1", at: new Date(2026, 11, 22, 12) },
      ],
      day,
    );
    expect(m.tasks).toHaveLength(2);
    expect(m.habits).toHaveLength(2);
  });

  it("a built station makes things from what's done after it was built", () => {
    const bought = new Date(2026, 11, 20, 8);
    const before = Array.from({ length: 5 }, (_, i) => new Date(2026, 11, 19, i));
    const after = Array.from({ length: 4 }, (_, i) => new Date(2026, 11, 20, 9 + i));
    const [printer, woodshop] = deriveWorkshop([{ item: "printer", cost: 40, at: bought }], [...before, ...after]);
    expect(printer).toMatchObject({ built: true, done: 4 });
    expect(printer?.made.map((m) => m.key)).toEqual(["made_rocket"]);
    expect(printer?.making).toMatchObject({ key: "made_arlo", left: 6 });
    expect(woodshop).toMatchObject({ built: false, made: [], making: null });
  });

  it("shows stations and what they made in the room", () => {
    const pieces = roomPieces({
      stage: 1,
      slips: NO_SLIPS,
      unlocks: { lamp: false, arlo: false, bed: false, shoes: false, poster: false, hoodie: false },
      building: false,
      owned: ["printer"],
      made: ["made_rocket"],
    });
    expect(pieces).toEqual(expect.arrayContaining(["station_printer", "maker_shelf", "made_rocket"]));
    expect(pieces).not.toContain("station_woodshop");
  });
});

describe("mini me places and clothes", () => {
  const weekday = (h: number, m = 0) => new Date(2026, 11, 21, h, m); // a Monday
  it("work at the office moves him to the office, Dash stays home", () => {
    const office = planRoutine(base({ now: weekday(10), timer: { label: "Lucid sync", category: "work" } }));
    expect(office.scene).toBe("office");
    expect(office.cycle.map((a) => a.key)).toContain("whiteboard");
    const dash = planRoutine(base({ now: weekday(10), timer: { label: "Dash", category: "work" } }));
    expect(dash.scene).toBe("room");
    const weekend = planRoutine(base({ now: at(10), timer: { label: "Lucid sync", category: "work" } }));
    expect(weekend.scene).toBe("room");
    const byPlace = planRoutine(base({ now: at(10), place: "Skydio" }));
    expect(byPlace.scene).toBe("office");
  });

  it("a commute or just leaving a place puts him in his car", () => {
    expect(planRoutine(base({ timer: { label: "Commute", category: "commute" } })).scene).toBe("car");
    const left = planRoutine(base({ onTheRoad: true }));
    expect(left.now.key).toBe("driving");
    expect(left.reason).toBe("You just left a place");
  });

  it("runs and walks happen in the park, Arlo comes on a dog walk", () => {
    const run = planRoutine(base({ timer: { label: "Run", category: "exercise" } }));
    expect(run).toMatchObject({ scene: "park", outfit: "workout" });
    expect(run.now.key).toBe("jogging");
    expect(planRoutine(base({ timer: { label: "Walk Arlo", category: null } })).now.key).toBe("walking_arlo");
    expect(planRoutine(base({ timer: { label: "Walk", category: "exercise" } })).now.key).toBe("walking");
  });

  it("PJs late at home, the picked fit otherwise", () => {
    expect(planRoutine(base({ now: at(20, 45), fit: "suit" })).outfit).toBe("pjs");
    expect(planRoutine(base({ now: at(23) })).outfit).toBe("pjs");
    expect(planRoutine(base({ now: at(14), fit: "denim" })).outfit).toBe("denim");
  });

  it("knows when he's on the road", () => {
    const now = at(9);
    expect(isOnTheRoad([{ kind: "leave", occurredAt: new Date(now.getTime() - 10 * 60_000) }], now)).toBe(true);
    expect(isOnTheRoad([{ kind: "leave", occurredAt: new Date(now.getTime() - 60 * 60_000) }], now)).toBe(false);
    expect(
      isOnTheRoad(
        [
          { kind: "leave", occurredAt: new Date(now.getTime() - 20 * 60_000) },
          { kind: "arrive", occurredAt: new Date(now.getTime() - 5 * 60_000) },
        ],
        now,
      ),
    ).toBe(false);
  });

  it("picks the newest fit he owns", () => {
    const owned = ["fit_denim"] as const;
    expect(wornFit([{ meta: { fit: "denim" }, at: at(9) }], owned)).toBe("denim");
    expect(wornFit([{ meta: { fit: "suit" }, at: at(9) }], owned)).toBe("everyday");
    expect(wornFit([], owned)).toBe("everyday");
  });
});
