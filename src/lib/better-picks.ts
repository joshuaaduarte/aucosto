// "Watch and read": a short list of things worth the time a feed would take,
// offered one at a time where the pull happens (the pause and lock screens)
// and kept at /app/picks. Videos play inside Aucosto, so there is no feed next
// to them and no autoplay after them.
//
// - The starter set below was picked for Josh from his goals, projects and
//   Someday list. Every link was opened and every length read on 2026-12-29;
//   reading times are the word count at 238 words a minute.
// - Anything he or an agent adds comes before the starter set.
// - A pause offers at most OFFER_MAX, so choosing never turns into browsing.
//
// Event log only: "pick.added" (refId = pick id, meta = the pick) and
// "pick.finished" / "pick.hidden" / "pick.restored" (newest per pick wins).
// Pure; tested in tests/better-picks.test.ts. Store: services/better-picks.ts.

import { daysBetween } from "@/lib/trips";

export const PICK_ADDED_EVENT = "pick.added";
export const PICK_FINISHED_EVENT = "pick.finished";
export const PICK_HIDDEN_EVENT = "pick.hidden";
export const PICK_RESTORED_EVENT = "pick.restored";
export const PICK_EVENTS = [PICK_ADDED_EVENT, PICK_FINISHED_EVENT, PICK_HIDDEN_EVENT, PICK_RESTORED_EVENT];

export const PICK_TITLE_MAX = 140;
/** Offered on one pause before "Another" comes round again. */
export const OFFER_MAX = 4;
/** What a pause offers first: about the length of a scroll. */
export const SHORT_MINUTES = 15;

export const PICK_TOPICS = [
  { key: "making", label: "Making things" },
  { key: "engineering", label: "Engineering" },
  { key: "dash", label: "Building Dash" },
  { key: "arlo", label: "Arlo" },
  { key: "ana", label: "You and Ana" },
  { key: "faith", label: "Faith" },
  { key: "body", label: "Body" },
  { key: "money", label: "Money" },
  { key: "other", label: "Other" },
] as const;
export type PickTopic = (typeof PICK_TOPICS)[number]["key"];
export const PICK_TOPIC_KEYS = PICK_TOPICS.map((topic) => topic.key) as [PickTopic, ...PickTopic[]];

export type PickKind = "watch" | "read";
export type Pick = {
  id: string;
  kind: PickKind;
  title: string;
  by: string | null;
  url: string;
  minutes: number | null;
  topic: PickTopic;
};
/** What a pause or lock screen needs to offer one. */
export type PickOffer = { id: string; title: string; detail: string; kind: PickKind };

const video = (id: string, title: string, by: string, seconds: number, topic: PickTopic): Pick => ({
  id: `yt-${id}`,
  kind: "watch",
  title,
  by,
  url: `https://www.youtube.com/watch?v=${id}`,
  minutes: Math.max(1, Math.round(seconds / 60)),
  topic,
});
const article = (id: string, title: string, by: string, words: number, url: string, topic: PickTopic): Pick => ({
  id,
  kind: "read",
  title,
  by,
  url,
  minutes: Math.max(1, Math.round(words / 238)),
  topic,
});

/** In the order they are offered: topics and kinds mixed, so days differ. */
export const STARTER_PICKS: readonly Pick[] = [
  video("UAQJJAQSg_g", "How a split-flap display works", "scottbez1", 221, "making"),
  article("pg-schlep", "Schlep Blindness", "Paul Graham", 852, "https://paulgraham.com/schlep.html", "dash"),
  video("wesm2OpE_2c", "How to train calmness in dogs", "Kikopup", 384, "arlo"),
  video("hUhisi2FBuw", "The ingenious design of the aluminum can", "engineerguy", 699, "engineering"),
  article("wbw-tail-end", "The Tail End", "Wait But Why", 1131, "https://waitbutwhy.com/2015/12/the-tail-end.html", "ana"),
  video("1AHWlZ_ptvc", "Acedia: the noonday devil", "Ascension Presents", 385, "faith"),
  video("BL2kmG2c5sM", "Making a minimalist card wallet", "Hahns Atelier", 482, "making"),
  article("pg-procrastination", "Good and Bad Procrastination", "Paul Graham", 1825, "https://paulgraham.com/procrastination.html", "dash"),
  video("hr9Nzi0EsPA", "Skydio X10: the airframe", "Skydio", 250, "engineering"),
  video("ib7Ain2aVR0", "The easiest way to improve your relationship", "The Gottman Institute", 129, "ana"),
  video("0VrLgzwTmTg", "10-minute morning mobility, follow along", "Tom Merrick", 742, "body"),
  article(
    "mmm-simple-math",
    "The Shockingly Simple Math Behind Early Retirement",
    "Mr. Money Mustache",
    1162,
    "https://www.mrmoneymustache.com/2012/01/13/the-shockingly-simple-math-behind-early-retirement/",
    "money",
  ),
  video("sFgtqgiAKoQ", "Train your dog to stop pulling on the leash", "Kikopup", 218, "arlo"),
  video("4j4Q_YBRJEI", "How a coffee maker pumps water", "engineerguy", 159, "engineering"),
  article(
    "salvatier-detail",
    "Reality Has a Surprising Amount of Detail",
    "John Salvatier",
    2347,
    "http://johnsalvatier.org/blog/2017/reality-has-a-surprising-amount-of-detail",
    "making",
  ),
  video("0sssKj0jpSo", "Skydio X10: autonomy", "Skydio", 201, "engineering"),
  video("AL8-EdNeFSA", "12 minutes that could change your relationship", "The Gottman Institute", 751, "ana"),
  video("lFwJF-_SUr0", "How I dial in espresso, part 1", "James Hoffmann", 429, "making"),
  article(
    "wof-acedia",
    "Acedia: Beating Back the Noonday Devil",
    "Word on Fire",
    1679,
    "https://www.wordonfire.org/articles/fellows/acedia-beating-back-the-noonday-devil/",
    "faith",
  ),
  video("ty9QSiVC2g0", "Gyroscopic precession", "Veritasium", 229, "engineering"),
  article(
    "housel-staying-wealthy",
    "Getting Wealthy vs. Staying Wealthy",
    "Morgan Housel",
    2708,
    "https://collabfund.com/blog/getting-wealthy-vs-staying-wealthy/",
    "money",
  ),
  video("a3EVqOPJ0UM", "Making a walnut and maple chess board", "Caleb's Fine Woodworking", 642, "making"),
  video("URlS9ZXQQgc", "Zone 2 basics: get faster by slowing down", "Hero Movement", 641, "body"),
  article("pg-hard-work", "How to Work Hard", "Paul Graham", 3317, "https://paulgraham.com/hwh.html", "dash"),
  video("aR6J1pPiRQo", "Bishop Barron on prayer", "Bishop Robert Barron", 780, "faith"),
  // Longer ones: a sit-down, not a scroll.
  video("z1iF1c8w5Lg", "How to talk to users", "Y Combinator", 1051, "dash"),
  video("h-Q9ydIR1Ec", "The strange problem of straight-line motion", "New Mind", 1077, "engineering"),
  article("pg-scale", "Do Things that Don't Scale", "Paul Graham", 4369, "https://paulgraham.com/ds.html", "dash"),
  video("zBUhQPPS9AY", "How startup fundraising works", "Y Combinator", 1691, "dash"),
  video("BuRyQYf03xA", "My dog won't stay out of mud so I made this", "Stuff Made Here", 1310, "making"),
  article("ciechanowski-gears", "Gears, with parts you can turn", "Bartosz Ciechanowski", 4569, "https://ciechanow.ski/gears/", "engineering"),
  article(
    "ciechanowski-watch",
    "Mechanical Watch, with parts you can turn",
    "Bartosz Ciechanowski",
    7965,
    "https://ciechanow.ski/mechanical-watch/",
    "engineering",
  ),
];

const VIDEO_ID = /^[\w-]{11}$/;

/** The id in any ordinary YouTube link (watch, youtu.be, shorts, live, embed), else null. */
export function youtubeId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = parsed.pathname.split("/").filter(Boolean);
  let id: string | null | undefined = null;
  if (host === "youtu.be") id = parts[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = parts[0] === "watch" ? parsed.searchParams.get("v") : ["shorts", "live", "embed"].includes(parts[0] ?? "") ? parts[1] : null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/** An http(s) link, tidied, or null. A link pasted without https:// still works. */
export function cleanPickUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text) || text.length > 2000) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || url.username) return null;
    const id = youtubeId(url.href);
    return id ? `https://www.youtube.com/watch?v=${id}` : url.href;
  } catch {
    return null;
  }
}

export type PickState = "open" | "finished" | "hidden";
export type PickRow = Pick & { state: PickState; /** Added by him or an agent, not part of the starter set. */ added: boolean };

type EventRow = { type: string; refId: string | null; meta: unknown; at: Date };

function addedPick(refId: string, meta: unknown): Pick | null {
  const m = (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>;
  const url = typeof m.url === "string" ? cleanPickUrl(m.url) : null;
  const title = typeof m.title === "string" ? m.title.trim().slice(0, PICK_TITLE_MAX) : "";
  if (!url || !title) return null;
  return {
    id: refId,
    kind: youtubeId(url) || m.kind === "watch" ? "watch" : "read",
    title,
    by: typeof m.by === "string" && m.by.trim() ? m.by.trim().slice(0, 80) : null,
    url,
    minutes: typeof m.minutes === "number" && m.minutes > 0 ? Math.round(m.minutes) : null,
    topic: PICK_TOPICS.find((topic) => topic.key === m.topic)?.key ?? "other",
  };
}

/** Every pick with where it stands: added ones first (newest first), then the starter set. */
export function foldPicks(events: readonly EventRow[]): PickRow[] {
  const added = new Map<string, Pick>();
  const state = new Map<string, PickState>();
  for (const event of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!event.refId) continue;
    if (event.type === PICK_ADDED_EVENT) {
      const pick = addedPick(event.refId, event.meta);
      if (pick) added.set(event.refId, pick);
    } else if (event.type === PICK_FINISHED_EVENT) state.set(event.refId, "finished");
    else if (event.type === PICK_HIDDEN_EVENT) state.set(event.refId, "hidden");
    else if (event.type === PICK_RESTORED_EVENT) state.set(event.refId, "open");
  }
  const row = (pick: Pick, isAdded: boolean): PickRow => ({ ...pick, added: isAdded, state: state.get(pick.id) ?? "open" });
  return [...[...added.values()].reverse().map((pick) => row(pick, true)), ...STARTER_PICKS.map((pick) => row(pick, false))];
}

/** "Watch · 4 min · scottbez1" */
export function pickDetail(pick: Pick): string {
  return [
    pick.kind === "watch" ? "Watch" : "Read",
    pick.minutes ? `${pick.minutes} min` : null,
    pick.by,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * What this pause offers: his own first, then short ones, moving one along
 * with each pause and starting somewhere new each day.
 */
export function offersForPause(input: { picks: readonly PickRow[]; dayKey: string; pausesToday: number }): PickOffer[] {
  const open = input.picks.filter((pick) => pick.state === "open");
  const short = (pick: PickRow) => pick.minutes === null || pick.minutes <= SHORT_MINUTES;
  const turn = Math.max(0, daysBetween("2026-01-01", input.dayKey)) * 3 + input.pausesToday;
  const rotate = (rows: PickRow[]) => (rows.length === 0 ? [] : [...rows.slice(turn % rows.length), ...rows.slice(0, turn % rows.length)]);
  return [
    ...rotate(open.filter((pick) => pick.added && short(pick))),
    ...rotate(open.filter((pick) => !pick.added && short(pick))),
    ...rotate(open.filter((pick) => !short(pick))),
  ]
    .slice(0, OFFER_MAX)
    .map((pick) => ({ id: pick.id, title: pick.title, detail: pickDetail(pick), kind: pick.kind }));
}
