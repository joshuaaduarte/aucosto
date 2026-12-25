import { describe, expect, it } from "vitest";
import { doneMoments, wornFit } from "@/lib/mini-me-focus";
import { roomPieces, NO_SLIPS } from "@/lib/mini-me-look";
import { STATION_SCENE, activityFor, anaActivity, freeTimeLoop, isOnTheRoad, isSleepTime, plainLabel, planRoutine, type RoutineInput } from "@/lib/mini-me-routine";

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

const base = (over: Partial<RoutineInput> = {}): RoutineInput => ({
  now: at(14),
  timer: null,
  appOpen: null,
  stage: 1,
  built: { printer: true, woodshop: true },
  owned: { beanBag: true },
  ...over,
});

describe("mini me routine", () => {
  const dash = { label: "Dash", category: "work", end: at(15, 30), itemId: "b1" };

  it("does the block your plan has now, and offers to be joined", () => {
    const r = planRoutine(base({ plan: dash }));
    expect(r).toMatchObject({ follows: "plan", scene: "loft", live: true, alone: null });
    expect(r.now.label).toBe("Working on Dash at his desk");
    expect(r.reason).toBe("Your plan says Dash until 3:30 PM");
    expect(r.join).toEqual({ label: "Dash", category: "work", itemId: "b1" });
  });

  it("a running timer beats the plan, and there's nothing to join", () => {
    const r = planRoutine(base({ plan: dash, timer: { label: "Read", category: "reading" } }));
    expect(r).toMatchObject({ follows: "timer", join: null, scene: "living" });
  });

  it("a watched app open never has him on his phone: he carries on and minds", () => {
    const r = planRoutine(base({ appOpen: "Instagram", plan: dash }));
    expect(r.now.key).toBe("working");
    expect(r.alone).toEqual({ level: 2, line: "Instagram is open, so he's on Dash by himself." });
    expect(planRoutine(base({ appOpen: "Instagram", timer: { label: "Dash", category: "work" } })).alone?.level).toBe(2);
    expect(planRoutine(base({ appOpen: "Instagram" })).alone?.line).toBe("Instagram is open. He'd rather have you.");
  });

  it("looks round for you after an app, or once phone time piles up, but not while you work", () => {
    expect(planRoutine(base({ plan: dash, appJustNow: "Instagram" })).alone?.level).toBe(1);
    expect(planRoutine(base({ plan: dash, stage: 2.5, phoneMinutes: 95 })).alone?.line).toContain("1h 35m");
    expect(planRoutine(base({ timer: { label: "Dash", category: "work" }, stage: 2.5, phoneMinutes: 95 })).alone).toBeNull();
    expect(planRoutine(base({ plan: dash })).alone).toBeNull();
  });

  it("goes to bed on time whatever the phone says", () => {
    const r = planRoutine(base({ now: at(23), appOpen: "YouTube", plan: dash }));
    expect(r.now.key).toBe("sleeping");
    expect(r.alone).toMatchObject({ level: 1 });
    expect(r.join).toBeNull();
  });

  it("does each thing in the room it belongs to", () => {
    const where = (label: string, category: string | null = null) => planRoutine(base({ timer: { label, category } })).scene;
    expect(where("Make dinner")).toBe("kitchen");
    expect(where("Lunch")).toBe("kitchen");
    expect(where("Dishes")).toBe("kitchen");
    expect(where("Shower")).toBe("bath");
    expect(where("Wash face + brush teeth")).toBe("bath");
    expect(where("Laundry")).toBe("bedroom");
    expect(where("Meditate")).toBe("living");
    expect(where("Movie with Ana")).toBe("living");
    expect(where("Dash", "work")).toBe("loft");
    // A work title can say lunch and still be work.
    expect(where("Lunch and learn deck", "work")).toBe("loft");
  });

  it("leaves a block's name out for anyone else", () => {
    const r = planRoutine(base({ plan: { ...dash, label: "Ana's present", category: null } }));
    expect(plainLabel(r.now)).not.toContain("Ana");
  });

  it("has Ana in the bedroom at any hour", () => {
    expect(anaActivity(at(14), "bedroom")).toBe("reading");
    expect(anaActivity(at(23), "bedroom")).toBe("sleeping");
    expect(anaActivity(at(14), "office")).toBeNull();
  });

  it("a running timer puts him at the matching station", () => {
    const ctx = base();
    expect(activityFor({ label: "Dash", category: "work" }, ctx)).toBe("working");
    expect(activityFor({ label: "Print drone arm", category: null }, ctx)).toBe("printing");
    expect(activityFor({ label: "Sand the shelf", category: "diy" }, ctx)).toBe("woodworking");
    expect(activityFor({ label: "Read", category: "reading" }, ctx)).toBe("reading");
    expect(activityFor({ label: "Workout", category: "exercise" }, ctx)).toBe("jogging");
    expect(activityFor({ label: "Stretch", category: "exercise" }, ctx)).toBe("stretching");
    const r = planRoutine(base({ timer: { label: "Dash", category: "work" } }));
    expect(r.now.label).toBe("Working on Dash at his desk");
    expect(r.reason).toBe("Your Dash timer is running");
  });

  it("falls back when a station isn't built", () => {
    const ctx = base({ built: { printer: false, woodshop: false } });
    expect(activityFor({ label: "3D print", category: null }, ctx)).toBe("working");
    expect(activityFor({ label: "woodworking", category: null }, ctx)).toBe("tinkering");
  });

  it("sleeps from 9:30 PM to 4:30 AM, in the double bed", () => {
    expect(isSleepTime(at(21, 29))).toBe(false);
    expect(isSleepTime(at(21, 30))).toBe(true);
    expect(isSleepTime(at(4, 29))).toBe(true);
    expect(isSleepTime(at(4, 30))).toBe(false);
    expect(planRoutine(base({ now: at(23) })).now).toMatchObject({ key: "sleeping", station: "bed" });
  });

  it("free time takes him round the home, by time of day", () => {
    expect(freeTimeLoop(at(14, 0), base())).toEqual(["working", "printing", "arlo", "woodworking"]);
    expect(freeTimeLoop(at(18, 0), base({ built: { printer: false, woodshop: false } }))).toEqual(["cooking", "eating", "dishes", "arlo", "tinkering"]);
    for (let h = 5; h < 21; h++) {
      const rooms = new Set(planRoutine(base({ now: at(h) })).cycle.map((a) => STATION_SCENE[a.station]));
      expect(rooms.size, `${h}:00`).toBeGreaterThan(1);
    }
  });

  it("says hi first when bright and in the living room, but leads with a real activity", () => {
    const r = planRoutine(base({ stage: 0, now: at(14, 30) }));
    expect(r.cycle[0]?.key).toBe("waving");
    expect(r.now.key).not.toBe("waving");
    expect(r.live).toBe(false);
  });
});

describe("mini me building", () => {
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

  it("shows stations and what they made in the room", () => {
    const pieces = roomPieces({
      stage: 1,
      slips: NO_SLIPS,
      building: false,
      owned: [],
      has: ["printer", "made_rocket"],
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
    expect(dash.scene).toBe("loft");
    const weekend = planRoutine(base({ now: at(10), timer: { label: "Lucid sync", category: "work" } }));
    expect(weekend.scene).toBe("loft");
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
