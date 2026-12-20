// The one list of Mini Josh's places, checked against the measured size of
// every piece (src/lib/mini-me-footprints.json). This is the "nothing passes
// through anything" gate that runs on every push: lanes keep clear of
// furniture and no arrangement the app can save puts one thing in another.
import { describe, expect, it } from "vitest";
import { STATION_SCENE, type SceneKey, type StationKey } from "@/lib/mini-me-routine";
import {
  DECOR_ITEMS,
  FOOTPRINTS,
  SCENES,
  clutterHidden,
  decorChoices,
  decorHome,
  decorSpots,
  isObstacle,
  laneGap,
  layoutFromEvents,
  layoutProblem,
  moveDecor,
  sceneLanes,
} from "@/lib/mini-me-scenes";

const scenes = Object.keys(SCENES) as SceneKey[];

describe("scene list", () => {
  it("has every station the routine can send him to, in the right place", () => {
    for (const [station, scene] of Object.entries(STATION_SCENE) as Array<[StationKey, SceneKey]>) {
      expect(SCENES[scene].stations[station], `${station} in ${scene}`).toBeDefined();
    }
    for (const scene of scenes) {
      for (const station of Object.keys(SCENES[scene].stations) as StationKey[]) expect(STATION_SCENE[station]).toBe(scene);
    }
  });

  it("only sends him to stations of its own scene when a piece is tapped", () => {
    for (const scene of scenes) {
      for (const tap of Object.values(SCENES[scene].taps)) expect(SCENES[scene].stations[tap.station]).toBeDefined();
    }
  });

  it("names pieces that exist in the art", () => {
    for (const scene of scenes) {
      for (const station of Object.values(SCENES[scene].stations)) {
        for (const name of station.uses ?? []) expect(FOOTPRINTS[scene][name], `${scene}/${name}`).toBeDefined();
      }
    }
    for (const item of DECOR_ITEMS) {
      for (const name of [item.name, ...(item.twins ?? [])]) expect(FOOTPRINTS.room[name], name).toBeDefined();
    }
  });
});

describe("walking lanes", () => {
  // The nearest any open-floor lane comes to the box round a piece he isn't
  // using. Boxes are bigger than round things, so these are floors, not his
  // true clearance (the 3D clip test measures that). Never lower them: move
  // the furniture or the lane instead.
  const FLOOR: Partial<Record<SceneKey, number>> = { room: 0.45, office: 0.25 };

  for (const scene of scenes) {
    it(`${scene}: lanes keep clear of furniture`, () => {
      for (const lane of sceneLanes(scene)) {
        const uses = new Set(SCENES[scene].stations[lane.station]?.uses ?? []);
        for (const [name, box] of Object.entries(FOOTPRINTS[scene])) {
          if (uses.has(name) || !isObstacle(name, box) || /^(slip_|mess_)/.test(name)) continue;
          expect(laneGap(lane.from, lane.to, box), `${scene}: ${lane.station} lane vs ${name}`).toBeGreaterThanOrEqual(FLOOR[scene] ?? 0);
        }
      }
    });
  }

  it("measures the gap from a lane to a box", () => {
    expect(laneGap([0, 0], [4, 0], [1, 0, 1, 2, 1, 2])).toBeCloseTo(1, 5);
    expect(laneGap([0, 0], [4, 0], [1, 0, -1, 2, 1, 1])).toBe(0);
  });
});

describe("rearranging", () => {
  it("is fine with everything at home", () => {
    expect(layoutProblem({})).toBeNull();
  });

  it("offers at least one other spot for most pieces, and every offer holds up", () => {
    let total = 0;
    for (const item of DECOR_ITEMS) {
      for (const spot of decorChoices({}, item.name)) {
        total += 1;
        expect(layoutProblem(moveDecor({}, item.name, spot.at)), `${item.name} -> ${spot.id}`).toBeNull();
      }
    }
    expect(total).toBeGreaterThanOrEqual(6);
  });

  it("holds up two moves deep", () => {
    for (const a of DECOR_ITEMS) {
      for (const first of decorChoices({}, a.name)) {
        const one = moveDecor({}, a.name, first.at);
        for (const b of DECOR_ITEMS) {
          for (const second of decorChoices(one, b.name)) expect(layoutProblem(moveDecor(one, b.name, second.at))).toBeNull();
        }
      }
    }
  });

  it("says no to a piece inside furniture, off the floor or in his way", () => {
    expect(layoutProblem({ big_plant: [-1.4, -4.0] })).toMatch(/No room/); // on the desk
    expect(layoutProblem({ unlock_lamp: [9, 9] })).toMatch(/No room/);
    expect(layoutProblem({ made_stool: [1.1, -0.9] })).toMatch(/in his way/); // the hub
    expect(layoutProblem({ desk: [0, 0] })).toMatch(/can't be moved/);
  });

  it("trades places and forgets pieces that went back home", () => {
    const lamp = decorHome("unlock_lamp");
    const stool = decorHome("made_stool");
    const swapped = moveDecor({}, "unlock_lamp", stool);
    expect(swapped.unlock_lamp).toEqual(stool);
    expect(swapped.made_stool).toEqual(lamp);
    expect(moveDecor(swapped, "unlock_lamp", lamp)).toEqual({});
  });

  it("moves the day's clutter out from under furniture", () => {
    const corner = decorSpots().find((s) => s.id === "front_corner")!;
    expect(clutterHidden({})).toEqual([]);
    expect(clutterHidden({ unlock_lamp: corner.at }).every((name) => name.startsWith("mess_") || name.startsWith("slip_"))).toBe(true);
  });

  it("reads the newest saved arrangement and drops one that no longer holds", () => {
    const stool = decorHome("made_stool");
    const good = moveDecor({}, "unlock_lamp", stool);
    expect(layoutFromEvents([{ meta: { layout: good } }, { meta: { layout: {} } }])).toEqual(good);
    expect(layoutFromEvents([{ meta: { layout: { big_plant: [-1.4, -4.0] } } }])).toEqual({});
    expect(layoutFromEvents([{ meta: { layout: { big_plant: ["a", 1] } } }])).toEqual({});
    expect(layoutFromEvents([])).toEqual({});
  });
});
