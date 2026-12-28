// Weekly review records. A saved review is one "review.saved" event (see
// src/lib/weekly-review.ts for the meta shape), so this service only reads
// and writes the event log. The review page's action does the cross-tool
// work (moving the picked tasks, ticking the "Weekly review" habit) through
// the do and habits services.

import "server-only";
import { requireCan } from "@/lib/auth/can";
import { listEventsOfTypeSince, recordEvent } from "@/lib/services/events";
import { TAKE_OFF_EVENT, type TakeOffKind } from "@/lib/take-off";
import { parseSavedReview, type SavedReview } from "@/lib/weekly-review";

const REVIEW_SAVED = "review.saved";
const REVIEW_SHIPPED = "review.shipped";
const WEEK_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Reviews saved since `since`, newest first. Empty on failure (cosmetic). */
export async function listSavedReviews(userId: string, since: Date): Promise<SavedReview[]> {
  requireCan(userId, "review", "read");
  try {
    const events = await listEventsOfTypeSince(userId, REVIEW_SAVED, since, { limit: 50 });
    return events.flatMap((event) => {
      const review = parseSavedReview(event.meta, event.at);
      return review ? [review] : [];
    });
  } catch (error) {
    console.error("listSavedReviews failed", error);
    return [];
  }
}

export async function recordSavedReview(
  userId: string,
  review: Omit<SavedReview, "at">,
): Promise<void> {
  requireCan(userId, "review", "write");
  await recordEvent({
    userId,
    tool: "review",
    type: REVIEW_SAVED,
    refId: review.reviewedWeek,
    meta: {
      reviewedWeek: review.reviewedWeek,
      forWeek: review.forWeek,
      priorities: review.priorities,
      note: review.note,
      ship: review.ship,
      shipTo: review.shipTo,
    },
  });
}

/** Weeks ("YYYY-MM-DD" Mondays) whose "share one thing" was ticked. Empty on failure. */
export async function listShippedWeeks(userId: string, since: Date): Promise<Set<string>> {
  requireCan(userId, "review", "read");
  try {
    const events = await listEventsOfTypeSince(userId, REVIEW_SHIPPED, since, { limit: 50 });
    // Newest first: the newest event per week decides (an untick records shipped: false).
    const decided = new Map<string, boolean>();
    for (const event of events) {
      const meta = (event.meta ?? {}) as { forWeek?: unknown; shipped?: unknown };
      if (typeof meta.forWeek !== "string" || decided.has(meta.forWeek)) continue;
      decided.set(meta.forWeek, meta.shipped !== false);
    }
    return new Set([...decided].filter(([, shipped]) => shipped).map(([week]) => week));
  } catch (error) {
    console.error("listShippedWeeks failed", error);
    return new Set();
  }
}

export async function setShipped(userId: string, forWeek: string, shipped: boolean): Promise<void> {
  requireCan(userId, "review", "write");
  if (!WEEK_KEY.test(forWeek)) throw new Error("Unknown week.");
  await recordEvent({ userId, tool: "review", type: REVIEW_SHIPPED, refId: forWeek, meta: { forWeek, shipped } });
}

/** What came off before the picks: titles for one forWeek, taken-back ones left out. Empty on failure. */
export async function listTookOff(userId: string, forWeek: string, since: Date): Promise<string[]> {
  requireCan(userId, "review", "read");
  try {
    const events = await listEventsOfTypeSince(userId, TAKE_OFF_EVENT, since, { limit: 50 });
    const titles = new Map<string, string | null>();
    // Newest first: the newest event per thing decides.
    for (const event of events) {
      const meta = (event.meta ?? {}) as { forWeek?: unknown; title?: unknown; undone?: unknown };
      if (!event.refId || meta.forWeek !== forWeek || titles.has(event.refId)) continue;
      titles.set(event.refId, meta.undone !== true && typeof meta.title === "string" ? meta.title : null);
    }
    return [...titles.values()].filter((title): title is string => title !== null);
  } catch (error) {
    console.error("listTookOff failed", error);
    return [];
  }
}

export async function recordTookOff(
  userId: string,
  input: { forWeek: string; kind: TakeOffKind; id: string; title: string; undone: boolean },
): Promise<void> {
  requireCan(userId, "review", "write");
  const { id, ...meta } = input;
  await recordEvent({ userId, tool: "review", type: TAKE_OFF_EVENT, refId: id, meta });
}
