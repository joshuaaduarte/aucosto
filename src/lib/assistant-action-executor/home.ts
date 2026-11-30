// Assistant action executor — Home (shared household lists).

import "server-only";
import { getHouseholdMembership } from "@/lib/household";
import { parseListItemsInput } from "@/lib/home";
import { addHomeListItems, listHomeLists } from "@/lib/services/home";
import { AddHomeListItemsInput } from "./schemas";
import { err, err2, zodErr } from "./shared";
import { ExecuteResult, PreviewResult } from "./types";

/** Home rows belong to the household's shared data user when there is one. */
async function resolveHomeUserId(userId: string): Promise<string> {
  const membership = await getHouseholdMembership(userId);
  return membership && !membership.removed ? membership.dataUserId : userId;
}

export async function previewAddHomeListItems(
  userId: string,
  raw: unknown,
): Promise<PreviewResult> {
  const parsed = AddHomeListItemsInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const titles = parseListItemsInput(parsed.data.items);
  if (titles.length === 0) return err("items is empty — pass one or more items, comma separated");

  const homeUserId = await resolveHomeUserId(userId);
  const lists = await listHomeLists(homeUserId);
  if (lists.length === 0) {
    return err("There are no Home lists yet — create one in the app first (Home → New list).");
  }
  const names = lists.map((list) => `"${list.name}"`).join(", ");
  const wanted = parsed.data.listName?.trim().toLowerCase();
  let list = wanted ? lists.find((candidate) => candidate.name.toLowerCase() === wanted) : undefined;
  if (wanted && !list) {
    const partial = lists.filter((candidate) => candidate.name.toLowerCase().includes(wanted));
    if (partial.length === 1) list = partial[0];
  }
  if (!list && !wanted && lists.length === 1) list = lists[0];
  if (!list) {
    return err(
      wanted
        ? `No Home list matches "${parsed.data.listName}" — lists are: ${names}.`
        : `Which list? Pass listName — lists are: ${names}.`,
    );
  }

  return {
    ok: true,
    previewText: `Add to "${list.name}": ${titles.join(", ")}`,
    normalizedInput: { homeUserId, listId: list.id, listName: list.name, items: titles.join(", ") },
    warnings: [],
  };
}

export async function executeAddHomeListItems(
  userId: string,
  n: Record<string, unknown>,
): Promise<ExecuteResult> {
  const added = await addHomeListItems(String(n.homeUserId), userId, String(n.listId), String(n.items));
  if (added === 0) return err2(`Everything is already on "${n.listName}"`);
  return {
    ok: true,
    recordId: String(n.listId),
    recordType: "HomeList",
    summary: `Added to "${n.listName}": ${n.items}`,
  };
}
