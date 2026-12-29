// How Mini Josh and his room look. Pure: from the day's rules (stage 0 to 4,
// slips, what he has earned) and the focus project to a mood picture and the set of
// room pieces that show. The art itself is made in Blender
// (public/mini-me/: one picture per mood and outfit for Today, one 3D model
// per mood plus the room for his page). Rules for the stage and slips:
// src/lib/mini-me.ts; focus project and shop: src/lib/mini-me-focus.ts.

import type { SceneKey } from "./mini-me-routine";
import type { ShopItemKey } from "@/lib/mini-me-focus";

export type MiniMeSlips = {
  /** Short sleep: coffee cups on the sill. */
  tired: number;
  /** Teeth not brushed: the toothpaste is still out by the basin. */
  teeth: number;
  /** Nothing eaten logged: takeout box and an empty plate. */
  hungry: number;
  /** Not moving: dusty shoes by the door. */
  stiff: number;
  /** Money not caught up: envelopes and bills. */
  money: number;
  /** Focus habits missed twice running: 0, 1 or 2 plants droop. */
  habitsMissed: number;
};

export const NO_SLIPS: MiniMeSlips = { tired: 0, teeth: 0, hungry: 0, stiff: 0, money: 0, habitsMissed: 0 };

/** The five moods, gentlest first. He gets tired, never gross. */
export const MOOD_NAMES = ["Bright", "Good", "Drifting", "Zoned out", "Running on empty"] as const;

export type MoodKey = "bright" | "good" | "drifting" | "zoned" | "empty" | "focus";

const MOOD_KEYS: MoodKey[] = ["bright", "good", "drifting", "zoned", "empty"];

export function clampStage(stage: number): number {
  return Number.isFinite(stage) ? Math.max(0, Math.min(4, stage)) : 0;
}

/** Which of the five moods a stage reads as (same rounding as the name). */
export function moodIndex(stage: number): number {
  return Math.min(4, Math.max(0, Math.floor(clampStage(stage) + 0.25)));
}

/** The picture and model to show: building a drone wins over the mood. */
export function moodKey(stage: number, building = false): MoodKey {
  return building ? "focus" : (MOOD_KEYS[moodIndex(stage)] ?? "bright");
}

/** Today's picture for a mood and the outfits he owns. */
export function moodPicture(mood: MoodKey, owned: readonly ShopItemKey[] = []): string {
  const beanie = owned.includes("beanie");
  const phones = owned.includes("headphones");
  const suffix = (beanie ? "-beanie" : "") + (phones ? "-phones" : "");
  return `/mini-me/josh-${mood}${suffix}.webp`;
}

export function moodModel(mood: MoodKey): string {
  return `josh-${mood}`;
}

/** What his page needs first: the place he's in and he himself (files in public/mini-me/). */
export function firstArt(scene: SceneKey, mood: MoodKey, asleep: boolean): string[] {
  return [scene, asleep ? "josh-sleep" : moodModel(mood)];
}

/** Soft card colour behind his picture, warm when he's well. */
export const MOOD_BACKDROP: Record<MoodKey, string> = {
  bright: "#F7E7C6",
  good: "#F1E7D8",
  drifting: "#E9E3DA",
  zoned: "#DEDDE6",
  empty: "#D4D3DE",
  focus: "#E3EEDF",
};

export type RoomInput = {
  stage: number;
  slips: MiniMeSlips;
  building: boolean;
  owned: readonly ShopItemKey[];
  /** What he has earned: step, build and gift keys (src/lib/mini-me-earning.ts). */
  has: readonly string[];
  /** The Skydio hoodie on its hook, from the first day there. */
  hoodie?: boolean;
  /** Something earned is waiting to be opened. */
  present?: boolean;
};

/** Things a room's own days bring that simply stand there once they're his. */
const ROOM_PIECES: Record<string, string[]> = {
  toys: ["lr_toys"],
  coffee_table: ["lr_table"],
  console: ["lr_console"],
  kettle: ["kt_kettle"],
  herbs: ["kt_herbs", "kt_runner"],
  spices: ["kt_shelf", "kt_mixer"],
  bed_rug: ["bd_rug"],
  dresser: ["bd_dresser"],
  tall_mirror: ["bd_mirror"],
  stars: ["bd_stars"],
  bath_mat: ["bt_mat"],
  towels: ["bt_towels"],
  fern: ["bt_plant"],
  mirror_lights: ["bt_lights"],
};

/** Things he makes at the printer or the bench that stand on the shelf over the bed. */
const ON_MAKER_SHELF = ["made_rocket", "made_arlo", "made_vase", "made_birdhouse", "made_box"];

/**
 * Names of the room and character pieces to show. Every switchable piece in
 * the models is named; anything not listed here is hidden. Pieces outside
 * SWITCHABLE_PIECES (walls, floor, the bed, the kitchen he rents with) always
 * show. He starts with folding tables, camp chairs, moving boxes and a blanket
 * for Arlo; each of those goes when what replaces it is earned. The list covers
 * the whole apartment: a room shows the ones it has.
 */
export function roomPieces(input: RoomInput): string[] {
  const { slips, owned } = input;
  const has = new Set(input.has);
  const stage = clampStage(input.stage);
  const on: string[] = [];
  on.push(...(has.has("desk") ? ["desk_proper", "chair_proper"] : ["desk_start", "chair_start"]));
  if (has.has("woodshop")) on.push("bench", "station_woodshop");
  else on.push(has.has("bench") ? "bench" : "start_boxes");
  if (has.has("lamp")) on.push("unlock_lamp");
  if (has.has("curtains")) on.push("curtains");
  if (has.has("rug")) on.push("rug");
  if (has.has("plant")) on.push("big_plant");
  if (has.has("bed")) on.push("unlock_bed", "bed_headboard");
  // Each room's own things (src/lib/mini-me-rooms.ts), and the plain ones they replace.
  on.push(...(has.has("sofa") ? ["lr_sofa"] : ["sofa_start"]));
  on.push(...(has.has("dining_table") ? ["kt_table", "kt_chair_two", "eat_chair_proper", "kt_stools"] : ["table_start", "eat_chair_start"]));
  for (const [key, pieces] of Object.entries(ROOM_PIECES)) if (has.has(key)) on.push(...pieces);
  // The fits he owns hang in the closet.
  for (const fit of ["fit_denim", "fit_flannel", "fit_varsity", "fit_suit"] as const) if (owned.includes(fit)) on.push(fit);
  if (has.has("pictures")) on.push("wall_art");
  if (has.has("printer")) on.push("station_printer");
  if (has.has("nightstand")) on.push("nightstand");
  if (input.hoodie) on.push("unlock_hoodie");
  if (has.has("poster")) on.push("unlock_poster");
  else if (has.has("chart")) on.push("poster_chart");
  // Shoes by the door: dusty when he hasn't moved, even before he has a good pair.
  if (slips.stiff > 0) on.push("shoes_dusty");
  else if (has.has("shoes")) on.push("unlock_shoes");
  on.push(stage < 2.5 ? "unlock_arlo_happy" : "unlock_arlo_low", has.has("arlo_cushion") ? "arlo_cushion" : "arlo_blanket");
  if (has.has("book_shelf")) {
    on.push("book_shelf");
    for (const k of [1, 2]) on.push(slips.habitsMissed >= k ? `plant_wilt_${k}` : `plant_ok_${k}`);
  }
  if (slips.tired > 0) on.push("slip_tired");
  if (slips.hungry > 0) on.push("slip_hungry");
  if (slips.money > 0) on.push("slip_money");
  if (slips.teeth > 0) on.push("slip_teeth");
  if (stage >= 2) on.push("mess_1");
  if (stage >= 3) on.push("mess_2");
  if (input.building) on.push("focus_drone");
  if (input.present) on.push("gift_box");
  const made = ON_MAKER_SHELF.filter((key) => has.has(key));
  if (made.length > 0) on.push("maker_shelf", ...made);
  if (has.has("made_stool")) on.push("made_stool");
  if (owned.includes("drone_shelf")) on.push("shop_drone_shelf");
  if (owned.includes("fairy_lights")) on.push("shop_fairy_lights");
  if (owned.includes("bean_bag")) on.push("shop_bean_bag");
  if (owned.includes("telescope")) on.push("shop_telescope");
  if (owned.includes("headphones")) on.push("acc_headphones");
  // The beanie presses his hair flat: its own squashed hair replaces his.
  on.push(owned.includes("beanie") ? "acc_beanie" : "hair");
  return on;
}

/** The pieces something earned puts in the room (for the reveal). */
export function piecesOf(thing: string): string[] {
  const all = roomPieces({ stage: 0, slips: NO_SLIPS, building: false, owned: [], has: [thing] });
  const bare = new Set(roomPieces({ stage: 0, slips: NO_SLIPS, building: false, owned: [], has: [] }));
  return all.filter((piece) => !bare.has(piece));
}

/** Every piece roomPieces can switch; the scene hides the ones not shown. */
export const SWITCHABLE_PIECES = [
  "desk_start",
  "desk_proper",
  "chair_start",
  "chair_proper",
  "start_boxes",
  "bench",
  "curtains",
  "rug",
  "big_plant",
  "bed_headboard",
  "wall_art",
  "nightstand",
  "book_shelf",
  "arlo_blanket",
  "arlo_cushion",
  "gift_box",
  "unlock_bed",
  "unlock_lamp",
  "unlock_hoodie",
  "unlock_poster",
  "poster_chart",
  "unlock_shoes",
  "shoes_dusty",
  "unlock_arlo_happy",
  "unlock_arlo_low",
  "plant_ok_1",
  "plant_ok_2",
  "plant_wilt_1",
  "plant_wilt_2",
  "slip_tired",
  "slip_hungry",
  "slip_money",
  "mess_1",
  "mess_2",
  "focus_drone",
  "station_printer",
  "station_woodshop",
  "maker_shelf",
  "made_rocket",
  "made_arlo",
  "made_vase",
  "made_birdhouse",
  "made_box",
  "made_stool",
  "shop_drone_shelf",
  "shop_fairy_lights",
  "shop_bean_bag",
  "shop_telescope",
  "sofa_start",
  "lr_sofa",
  "lr_toys",
  "lr_table",
  "lr_console",
  "table_start",
  "kt_table",
  "kt_chair_two",
  "kt_stools",
  "eat_chair_start",
  "eat_chair_proper",
  "kt_kettle",
  "kt_herbs",
  "kt_runner",
  "kt_shelf",
  "kt_mixer",
  "bd_rug",
  "bd_dresser",
  "bd_mirror",
  "bd_stars",
  "bt_mat",
  "bt_towels",
  "bt_plant",
  "bt_lights",
  "slip_teeth",
  "fit_denim",
  "fit_flannel",
  "fit_varsity",
  "fit_suit",
  "acc_headphones",
  "acc_beanie",
  "hair",
] as const;

export type RoomLight = {
  night: boolean;
  /** Which light falls in: early and late sun are warm and low. */
  time: "dawn" | "day" | "golden" | "night";
  /** 0 = warm and bright, 1 = dim blue with the phone the brightest thing. */
  dim: number;
  sky: string;
  /** What's behind his world, top to bottom: the sky's colours at this hour. */
  backdrop: [string, string];
  phoneGlow: number;
};

const BACKDROPS: Record<RoomLight["time"], [string, string]> = {
  dawn: ["#F6CDBF", "#FBEBDC"],
  day: ["#CFE4EE", "#F6EDDD"],
  golden: ["#F2B48A", "#FBE3C6"],
  night: ["#171C3A", "#3D3A63"],
};

const mix = (h1: string, h2: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(h1);
  const b = p(h2);
  const k = Math.max(0, Math.min(1, t));
  return "#" + a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * k).toString(16).padStart(2, "0")).join("");
};

/** Room light from the mood and the local hour (night is 6 PM to 6 AM). */
export function roomLight(stage: number, hour: number, building = false): RoomLight {
  const night = hour < 6 || hour >= 18;
  const dim = building ? 0 : Math.max(0, Math.min(1, (clampStage(stage) - 1) / 3));
  const day = mix("#BDE6FF", "#C9CCD8", dim);
  const dark = mix("#2A3360", "#151831", dim);
  // The sun's own colour tints the window early and late; a tired day greys it out.
  const time = night ? "night" : hour < 8 ? "dawn" : hour >= 16 ? "golden" : "day";
  const sky = time === "night" ? dark : time === "day" ? day : mix(time === "dawn" ? "#FFD3C2" : "#FFBE8A", "#C9CCD8", dim);
  const flat = night ? "#23243A" : "#D3D3DB";
  const backdrop: [string, string] = [mix(BACKDROPS[time][0], flat, dim * 0.7), mix(BACKDROPS[time][1], flat, dim * 0.7)];
  return { night, time, dim, sky, backdrop, phoneGlow: building ? 0 : Math.max(0, Math.min(1, clampStage(stage) - 1.5)) };
}
