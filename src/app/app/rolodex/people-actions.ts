"use server";

// Keep-in-touch cadences, gift lists and the "Met someone" quick card.
// Every action resolves the viewer, validates with zod and delegates to the
// rolodex services.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewerContext, resolveActiveUserId } from "@/lib/viewer-context";
import {
  addInteraction,
  createPerson,
  findPersonByName,
  getPerson,
  listPersons,
} from "@/lib/services/rolodex";
import { saveCircle, setKeepInTouch, snoozeLearnedNudge } from "@/lib/services/rolodex-reminders";
import {
  dismissMentionName,
  removeAutomaticInteraction,
  unresolvedMentionGroup,
} from "@/lib/services/rolodex-autolink";
import { resolveMentionsToPerson } from "@/lib/people-linking";
import { exactMentionMatches } from "@/lib/person-names";
import {
  addGift,
  getGift,
  removeGift,
  setOccasionBudget,
  updateGift,
} from "@/lib/services/rolodex-gifts";
import {
  mergePeople,
  setPersonHidden,
  skipCleanupSuggestions,
  undoMerge,
} from "@/lib/services/rolodex-merge";
import { suggestPurchase } from "@/lib/services/finance";
import { KEEP_IN_TOUCH_MAX_DAYS } from "@/lib/rolodex-reminders";
import { parsePriceCents } from "@/lib/rolodex-gifts";
import { localDateKey } from "@/lib/finance-suggestions";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function revalidatePeople(personId?: string) {
  revalidatePath("/app");
  revalidatePath("/app/rolodex");
  revalidatePath("/app/rolodex/gifts");
  if (personId) revalidatePath(`/app/rolodex/${personId}`);
}

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// ── Keep in touch ─────────────────────────────────────────────────────────

const cadenceSchema = z.object({
  personId: z.string().min(1),
  days: z.number().int().min(1).max(KEEP_IN_TOUCH_MAX_DAYS).nullable(),
});

export async function setKeepInTouchAction(personId: string, days: number | null): Promise<Result> {
  const parsed = cadenceSchema.safeParse({ personId, days });
  if (!parsed.success) return { ok: false, error: "Pick how often." };
  try {
    const userId = await resolveActiveUserId();
    const person = await getPerson(userId, parsed.data.personId);
    if (!person) return { ok: false, error: "That person isn't in your Rolodex." };
    await setKeepInTouch(userId, person.id, parsed.data.days, person.displayName);
    revalidatePeople(person.id);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save that.") };
  }
}

// ── Inner circle ──────────────────────────────────────────────────────────

const circleSchema = z
  .array(
    z.object({
      personId: z.string().min(1).max(100),
      inCircle: z.boolean(),
      cadenceDays: z.number().int().min(1).max(KEEP_IN_TOUCH_MAX_DAYS).nullable(),
    }),
  )
  .max(600);

/** Save the "Your people" screen: who is in the circle and how often to keep in touch. */
export async function saveCircleAction(
  picks: z.input<typeof circleSchema>,
): Promise<Result<{ added: number; removed: number }>> {
  const parsed = circleSchema.safeParse(picks);
  if (!parsed.success) return { ok: false, error: "Could not read those picks." };
  try {
    const userId = await resolveActiveUserId();
    const people = new Map((await listPersons(userId)).map((p) => [p.id, p.displayName]));
    const valid = parsed.data
      .filter((pick) => people.has(pick.personId))
      .map((pick) => ({ ...pick, name: people.get(pick.personId)! }));
    const result = await saveCircle(userId, valid);
    revalidatePeople();
    revalidatePath("/app/rolodex/circle");
    return { ok: true, added: result.added, removed: result.removed };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save your people.") };
  }
}

<<<<<<< HEAD
// ── Clean-up ──────────────────────────────────────────────────────────────

const personIdSchema = z.string().min(1).max(100);
const cleanupSchema = z.object({
  merges: z.array(z.object({ keepId: personIdSchema, fromId: personIdSchema })).max(100),
  hides: z.array(personIdSchema).max(200),
  skipped: z.array(z.string().min(1).max(250)).max(300),
});

function revalidateCleanup() {
  revalidatePeople();
  revalidatePath("/app/rolodex/cleanup");
  revalidatePath("/app/rolodex/[id]", "page");
}

/**
 * Apply what was ticked on the clean-up screen. One bad row doesn't stop the
 * rest; `problems` says which ones were left alone and why.
 */
export async function applyCleanupAction(
  input: z.input<typeof cleanupSchema>,
): Promise<Result<{ merged: number; hidden: number; problems: string[] }>> {
  const parsed = cleanupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Could not read those picks." };
  try {
    const userId = await resolveActiveUserId();
    let merged = 0;
    let hidden = 0;
    const problems: string[] = [];
    for (const { keepId, fromId } of parsed.data.merges) {
      try {
        await mergePeople(userId, keepId, fromId);
        merged += 1;
      } catch (error) {
        console.error("[rolodex] merge failed", error);
        problems.push(message(error, "One merge could not be done."));
      }
    }
    for (const personId of parsed.data.hides) {
      try {
        await setPersonHidden(userId, personId, true);
        hidden += 1;
      } catch (error) {
        console.error("[rolodex] hide failed", error);
        problems.push(message(error, "One contact could not be hidden."));
      }
    }
    await skipCleanupSuggestions(userId, parsed.data.skipped);
    revalidateCleanup();
    return { ok: true, merged, hidden, problems };
  } catch (error) {
    return { ok: false, error: message(error, "Could not clean up.") };
  }
}

export async function setPersonHiddenAction(personId: string, hidden: boolean): Promise<Result> {
  const parsed = z.object({ personId: personIdSchema, hidden: z.boolean() }).safeParse({ personId, hidden });
  if (!parsed.success) return { ok: false, error: "Unknown person." };
  try {
    await setPersonHidden(await resolveActiveUserId(), parsed.data.personId, parsed.data.hidden);
    revalidateCleanup();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save that.") };
  }
}

export async function undoMergeAction(mergeId: string): Promise<Result> {
  const parsed = personIdSchema.safeParse(mergeId);
  if (!parsed.success) return { ok: false, error: "Unknown merge." };
  try {
    await undoMerge(await resolveActiveUserId(), parsed.data);
    revalidateCleanup();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not undo that.") };
  }
}

=======
>>>>>>> 562a7c2e7bf3ac2ee11944fdd1927ce401169e5f
/** "Not now" on a learned keep-in-touch nudge: quiet for 30 days. */
export async function snoozeLearnedNudgeAction(personId: string): Promise<Result> {
  const parsed = z.string().min(1).max(100).safeParse(personId);
  if (!parsed.success) return { ok: false, error: "Unknown person." };
  try {
    const userId = await resolveActiveUserId();
    const person = await getPerson(userId, parsed.data);
    if (!person) return { ok: false, error: "That person isn't in your Rolodex." };
    await snoozeLearnedNudge(userId, person.id, person.displayName);
    revalidatePeople(person.id);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save that.") };
  }
}

// ── Automatic contact ─────────────────────────────────────────────────────

/** Remove a row the app added on its own. The same source won't add it again. */
export async function removeAutoInteractionAction(interactionId: string): Promise<Result> {
  const parsed = z.string().min(1).max(100).safeParse(interactionId);
  if (!parsed.success) return { ok: false, error: "Unknown entry." };
  try {
    const userId = await resolveActiveUserId();
    const removed = await removeAutomaticInteraction(userId, parsed.data);
    if (!removed) return { ok: false, error: "Only entries added automatically can be removed here." };
    revalidatePeople(removed.personId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not remove that.") };
  }
}

// ── Names that came up in @mentions ───────────────────────────────────────

const mentionNameSchema = z.string().trim().min(1).max(200);

/**
 * "Kareem came up 3 times. Add": adds Kareem (or uses the one person with
 * exactly that name) and links every mention of the name, with the
 * interaction each one stands for.
 */
export async function addPersonFromMentionNameAction(
  name: string,
): Promise<Result<{ personId: string; name: string; linked: number }>> {
  const parsed = mentionNameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, error: "Missing name." };
  try {
    const userId = await resolveActiveUserId();
    const group = await unresolvedMentionGroup(userId, parsed.data);
    if (!group) return { ok: false, error: "Nothing left to link for that name." };
    const existing = exactMentionMatches(
      group.name,
      (await listPersons(userId)).map((p) => ({ ...p, hasHistory: !!p.lastInteractionAt })),
    );
    const [firstName, ...rest] = group.name.split(/\s+/);
    const personId =
      existing.length === 1
        ? existing[0]!.id
        : await createPerson(userId, {
            displayName: group.name,
            firstName: firstName || null,
            lastName: rest.join(" ") || null,
            contactKind: "person",
          });
    const linked = await resolveMentionsToPerson(userId, group.mentionIds, personId);
    revalidatePeople(personId);
    return { ok: true, personId, name: group.name, linked };
  } catch (error) {
    return { ok: false, error: message(error, "Could not add them.") };
  }
}

/** "Not a person": stop asking about this name. */
export async function dismissMentionNameAction(name: string): Promise<Result<{ dismissed: number }>> {
  const parsed = mentionNameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, error: "Missing name." };
  try {
    const userId = await resolveActiveUserId();
    const dismissed = await dismissMentionName(userId, parsed.data);
    revalidatePeople();
    return { ok: true, dismissed };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save that.") };
  }
}

// ── Met someone ───────────────────────────────────────────────────────────

const metSchema = z.object({
  name: z.string().trim().min(1, "Add their name.").max(200),
  organization: z.string().trim().max(200).optional(),
  role: z.string().trim().max(200).optional(),
  relationshipType: z.enum(["coworker", "friend", "family", "acquaintance", "other"]).optional(),
  detail: z.string().trim().max(2000).optional(),
  followUpDays: z.number().int().min(1).max(90).nullable().optional(),
});

export type MetSomeoneInput = z.input<typeof metSchema>;

/**
 * Someone new: adds them (or finds them, when the name is already in the
 * Rolodex) and logs "Met <name>" with the detail you want to remember.
 */
export async function metSomeoneAction(
  input: MetSomeoneInput,
): Promise<Result<{ personId: string; existed: boolean; name: string }>> {
  const parsed = metSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const data = parsed.data;
  try {
    const userId = await resolveActiveUserId();
    const lower = data.name.toLowerCase();
    const existing = (await findPersonByName(userId, data.name)).find(
      (person) => person.displayName.toLowerCase() === lower,
    );
    const [firstName, ...rest] = data.name.split(/\s+/);
    const personId =
      existing?.id ??
      (await createPerson(userId, {
        displayName: data.name,
        firstName: firstName || null,
        lastName: rest.join(" ") || null,
        organization: data.organization || null,
        role: data.role || null,
        relationshipType: data.relationshipType ?? (data.organization ? "coworker" : "acquaintance"),
        contactKind: "person",
      }));
    const where = [data.role, data.organization].filter(Boolean).join(", ");
    let followUpDate: string | null = null;
    if (data.followUpDays) {
      const due = new Date();
      due.setDate(due.getDate() + data.followUpDays);
      followUpDate = localDateKey(due);
    }
    await addInteraction(userId, personId, {
      title: where ? `Met ${data.name} (${where})` : `Met ${data.name}`,
      body: data.detail || null,
      followUpNeeded: !!followUpDate,
      followUpDate,
    });
    revalidatePeople(personId);
    return { ok: true, personId, existed: !!existing, name: existing?.displayName ?? data.name };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save that.") };
  }
}

// ── Gift lists ────────────────────────────────────────────────────────────

const addGiftSchema = z.object({
  occasion: z.string().trim().min(1, "Name the occasion.").max(80),
  personId: z.string().min(1, "Pick who it's for."),
  idea: z.string().trim().min(1, "Say what the gift is.").max(200),
  price: z.string().trim().max(20).optional(),
});

export async function addGiftAction(input: z.input<typeof addGiftSchema>): Promise<Result<{ giftId: string }>> {
  const parsed = addGiftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const priceCents = parsePriceCents(parsed.data.price);
  if (parsed.data.price && priceCents === null) return { ok: false, error: "Enter a price like 25 or 19.99." };
  try {
    const userId = await resolveActiveUserId();
    const person = await getPerson(userId, parsed.data.personId);
    if (!person) return { ok: false, error: "That person isn't in your Rolodex." };
    const giftId = await addGift(userId, {
      occasion: parsed.data.occasion,
      personId: person.id,
      personName: person.displayName,
      idea: parsed.data.idea,
      priceCents,
    });
    revalidatePeople(person.id);
    return { ok: true, giftId };
  } catch (error) {
    return { ok: false, error: message(error, "Could not add that gift.") };
  }
}

/**
 * Mark a gift bought. With a price and `toMoney`, it also goes to Money →
 * Needs you as a suggested purchase, so it's counted once someone approves it.
 */
export async function markGiftBoughtAction(
  giftId: string,
  options: { price?: string; toMoney?: boolean } = {},
): Promise<Result<{ suggested: boolean }>> {
  const priceCents = options.price ? parsePriceCents(options.price) : undefined;
  if (options.price && priceCents === null) return { ok: false, error: "Enter a price like 25 or 19.99." };
  try {
    const context = await getViewerContext();
    if (!context) return { ok: false, error: "Not signed in." };
    const userId = context.effectiveUserId;
    const gift = await getGift(userId, giftId);
    if (!gift) return { ok: false, error: "That gift isn't on a list any more." };
    const updated = await updateGift(userId, giftId, {
      status: "bought",
      ...(priceCents !== undefined ? { priceCents } : {}),
    });
    let suggested = false;
    if (options.toMoney && updated.priceCents && context.financeVisible && !context.accessRemoved) {
      await suggestPurchase(context.financeUserId, {
        amountCents: updated.priceCents,
        description: `Gift: ${updated.idea}`,
        category: "Gifts",
        dateKey: localDateKey(new Date()),
        source: "gift-list",
      });
      suggested = true;
      revalidatePath("/app/finance");
    }
    revalidatePeople(gift.personId);
    return { ok: true, suggested };
  } catch (error) {
    return { ok: false, error: message(error, "Could not update that gift.") };
  }
}

export async function unmarkGiftBoughtAction(giftId: string): Promise<Result> {
  try {
    const userId = await resolveActiveUserId();
    const gift = await updateGift(userId, giftId, { status: "idea" });
    revalidatePeople(gift.personId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not update that gift.") };
  }
}

export async function removeGiftAction(giftId: string): Promise<Result> {
  try {
    const userId = await resolveActiveUserId();
    await removeGift(userId, giftId);
    revalidatePeople();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not remove that gift.") };
  }
}

export async function setOccasionBudgetAction(occasion: string, budget: string): Promise<Result> {
  const trimmed = budget.trim();
  const cents = trimmed ? parsePriceCents(trimmed) : null;
  if (trimmed && cents === null) return { ok: false, error: "Enter a budget like 300." };
  try {
    const userId = await resolveActiveUserId();
    await setOccasionBudget(userId, occasion, cents);
    revalidatePeople();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: message(error, "Could not save the budget.") };
  }
}
