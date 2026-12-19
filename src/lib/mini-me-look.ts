// How Mini Josh and his room look, from a rot stage (0 to 4) plus the day's
// slips and what he has unlocked. Pure numbers and colours only: the SVG
// lives in src/app/app/me/_components/. Rules for the stage and slips:
// src/lib/mini-me.ts.

export type MiniMeSlips = {
  /** Short sleep: bags, heavy lids, Zzz, coffee cups. */
  tired: number;
  /** Teeth not brushed: yellow teeth, green breath. */
  teeth: number;
  /** Nothing eaten logged: belly growl, empty-plate bubble, takeout. */
  hungry: number;
  /** Not moving: slump, stiff neck, dusty shoes. */
  stiff: number;
  /** Money not caught up: envelopes and bills. */
  money: number;
  /** Focus habits missed twice running: 0, 1 or 2 plants wilt. */
  habitsMissed: number;
};

export const NO_SLIPS: MiniMeSlips = { tired: 0, teeth: 0, hungry: 0, stiff: 0, money: 0, habitsMissed: 0 };

export type MiniMeUnlocks = {
  lamp: boolean;
  arlo: boolean;
  bed: boolean;
  shoes: boolean;
  poster: boolean;
  hoodie: boolean;
};

export const STAGE_NAMES = ["Fresh", "Dull", "Foggy", "Rotting", "Full rot"] as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const r1 = (v: number) => Math.round(v * 10) / 10;

export function mixHex(h1: string, h2: string, t: number): string {
  const parse = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = parse(h1);
  const b = parse(h2);
  return (
    "#" +
    a.map((v, i) => Math.round(lerp(v, b[i] ?? v, clamp01(t))).toString(16).padStart(2, "0")).join("")
  );
}

function ramp(cols: string[], t: number): string {
  const x = clamp01(t) * (cols.length - 1);
  const i = Math.min(cols.length - 2, Math.floor(x));
  return mixHex(cols[i] ?? "#000000", cols[i + 1] ?? cols[i] ?? "#000000", x - i);
}

export function clampStage(stage: number): number {
  return Number.isFinite(stage) ? Math.max(0, Math.min(4, stage)) : 0;
}

export function stageName(stage: number): (typeof STAGE_NAMES)[number] {
  return STAGE_NAMES[Math.min(4, Math.round(clampStage(stage)))] ?? "Fresh";
}

export function characterLook(stageIn: number, slips: MiniMeSlips = NO_SLIPS) {
  const s = clampStage(stageIn);
  const c = clamp01;
  const sick = c((s - 0.6) / 2.6);
  const slump = c(s / 3);
  const melt = c(s - 3);
  const skin = mixHex("#EDBE94", "#B9BE8E", sick);
  const jacket = mixHex("#C99A5B", "#86846A", c(s / 3));
  const tired = c(slips.tired);
  const dirty = c(slips.teeth);
  const hungry = c(slips.hungry);
  const stiff = c(slips.stiff);
  return {
    label: `Mini Josh, ${stageName(s)}`,
    skin,
    skinShade: mixHex(skin, "#8A5A3C", 0.22),
    noseLine: mixHex(skin, "#2B1D16", 0.45),
    jacket,
    jacketShade: mixHex(jacket, "#2B1D16", 0.2),
    hoodie: mixHex("#C4C8CC", "#979A93", c(s / 3)),
    collar: mixHex("#7A4A28", "#5C5642", c(s / 3)),
    hair: mixHex("#2A1D16", "#3A352C", sick),
    hairLight: mixHex("#5A4334", "#4E4A3E", sick),
    shadowFill: mixHex("#DADDD6", "#A9B07A", melt),
    shadowRx: Math.round(lerp(44, 80, melt)),
    dy: Math.round(lerp(0, 4, slump)),
    sx: r1(1 + melt * 0.2),
    sy: r1(1 - melt * 0.28),
    legs: r1(1 - melt),
    headDy: r1(lerp(0, 8, slump) + melt * 6 + stiff * 10),
    headRot: r1(lerp(0, 10, slump) + stiff * 9),
    browL: r1(lerp(-6, 12, c(s / 3))),
    browR: r1(lerp(6, -12, c(s / 3))),
    eyeRy: s >= 3.4 ? 0 : r1(Math.min(lerp(7.5, 3, c((s - 0.5) / 2.5)), lerp(7.5, 3.5, tired))),
    shine: s >= 3.4 ? 0 : r1(lerp(1, 0.2, c(s / 3))),
    lids: r1(Math.max(c((s - 0.5) * 1.5), tired)) * (s >= 3.4 ? 0 : 1),
    lidY: r1(lerp(90, 94, c((s - 0.5) / 2.5))),
    lidCurve: r1(lerp(86, 93, c((s - 0.5) / 2.5))),
    bags: r1(Math.max(c((s - 1) / 1.5), tired)),
    zzz: r1(tired),
    teethFill: mixHex("#FFFFFF", "#D9C35E", dirty),
    breath: r1(dirty),
    breathDy: 0,
    hungry: r1(hungry),
    blush: r1(c(1 - s / 1.4)),
    grin: r1(c(1 - s * 1.3)),
    flatMouth: r1(c(s * 1.3 - 0.1) * (1 - dirty)),
    stiffMarks: r1(stiff),
    grimace: r1(dirty * c(s * 1.3 - 0.1)),
    mouthY: Math.round(lerp(132, 120, c(s / 3.2))),
    armDown: r1(1 - c((s - 1) * 2)),
    phone: r1(c((s - 1) * 2)),
    glow: Math.round(c((s - 1) / 2) * 0.14 * 100) / 100,
    fog: r1(c(s - 1.6) * 0.95),
    mold: r1(c((s - 2.4) * 1.5)),
    stains: r1(c((s - 1.8) * 1.5)),
    messy: r1(c((s - 1.2) * 1.5)),
    greasy: r1(c((s - 2) * 1.5)),
    hollow: r1(Math.max(c((s - 1.4) / 1.6), tired * 0.8) * 0.45),
    glazed: s >= 3.4 ? 1 : 0,
    glassesRot: r1(lerp(0, -7, c((s - 1.5) / 2))),
    reflect: r1(c((s - 1.3) * 1.5) * (s >= 3.4 ? 0.5 : 0.85)),
    crack: r1(c((s - 2.7) * 2)),
    drool: r1(c((s - 2.9) * 2)),
    stink: r1(c((s - 2.2) * 1.5) * 0.9),
    goo: r1(c((s - 3.4) * 1.8)),
    flies: r1(c((s - 2.6) * 2)),
    shrooms: r1(c((s - 3.1) * 1.6)),
    sparkle: r1(c(1 - s * 1.6)),
  };
}

export type CharacterLook = ReturnType<typeof characterLook>;

/** The cozy room around him: light, colours, mess, and the slip props. */
export function roomLook(stageIn: number, slips: MiniMeSlips = NO_SLIPS) {
  const s = clampStage(stageIn);
  const c = clamp01;
  const t = s / 4;
  const close = c((s - 1.2) / 2.4);
  const hours = lerp(8, 25, t);
  const wilt = c(s / 3.2);
  const missed = Math.max(0, Math.min(2, Math.round(slips.habitsMissed)));
  const dead = "#A88A48";
  const alive = "#7CC47A";
  return {
    wall: ramp(["#FBEBD0", "#EADFCF", "#B3ADBD", "#6A6579", "#36323F"], t),
    wallDot: ramp(["#F3D9AE", "#DACDB9", "#9F98AC", "#5A5568", "#2C2834"], t),
    sideWall: ramp(["#F2DDBB", "#DDD1BF", "#A49EAF", "#5C5769", "#2C2935"], t),
    floor: ramp(["#E0B07A", "#C9A585", "#9A8676", "#665850", "#3F3733"], t),
    floorLine: ramp(["#C8925C", "#AE8C6D", "#82705F", "#52463F", "#2F2926"], t),
    trim: ramp(["#FFF6E6", "#F0E9DD", "#C3BDCB", "#7E7990", "#4C485A"], t),
    sky: ramp(["#BDE6FF", "#D5DCE2", "#A2A3C2", "#3E4268", "#1A1D38"], t),
    curtain: ramp(["#F29A7A", "#D69A86", "#987882", "#5E4C5E", "#3C3142"], t),
    rug: ramp(["#F4C2A5", "#DDBBA8", "#A99A9A", "#6B6266", "#443E42"], t),
    rugInner: ramp(["#FBE2CC", "#EAD7C8", "#BFB3B1", "#7D7377", "#514A4E"], t),
    blanket: ramp(["#8EC3E6", "#9EB9CC", "#8A93A6", "#5A5F70", "#3A3D4A"], t),
    sun: r1(c(1 - s * 1.3)),
    cloud: r1(c(1 - Math.abs(s - 1) * 1.2)),
    night: r1(c((s - 2.2) * 1.2)),
    beam: r1(c(1 - s * 1.2) * 0.4),
    curtainClose: r1(close),
    hourRot: Math.round((hours % 12) * 30),
    minRot: Math.round((hours % 1) * 360),
    crooked: r1(c((s - 2.6) * 2)),
    web: r1(c((s - 2.6) * 2)),
    stem: mixHex("#4E8A4F", "#7A6A3A", wilt),
    leaf: ramp(["#7CC47A", "#94B460", "#A8A050", "#9C7E3E", "#7C5E36"], t),
    plantWilt: r1(wilt),
    lampGlow: r1(c(1 - s / 2.4) * 0.55),
    laundry: r1(c((s - 1.4) * 2)),
    mess: r1(c((s - 2.2) * 2)),
    trash: r1(c((s - 3.1) * 2)),
    floorShrooms: r1(c((s - 3.4) * 2)),
    dark: r1(c((s - 1.5) / 2.5) * 0.7),
    screenGlow: r1(c((s - 1.5) * 1.2)),
    arloSad: r1(c((s - 1.8) / 1.5)),
    coffee: r1(c(slips.tired)),
    food: r1(c(slips.hungry)),
    money: r1(c(slips.money)),
    dust: r1(c(slips.stiff)),
    habit1: missed >= 1 ? dead : alive,
    habit1Droop: missed >= 1 ? 1 : 0,
    habit2: missed >= 2 ? dead : alive,
    habit2Droop: missed >= 2 ? 1 : 0,
    habitDrop: missed >= 2 ? 1 : 0,
  };
}

export type RoomLook = ReturnType<typeof roomLook>;
