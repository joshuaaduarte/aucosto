// Things to watch or read that an agent can put on the list (rules in
// src/lib/better-picks.ts).

import { cleanPickUrl, pickDetail, youtubeId, type Pick } from "@/lib/better-picks";
import { addPick } from "@/lib/services/better-picks";
import { AddPickInput } from "./schemas";
import { err, err2, zodErr } from "./shared";
import type { ExecuteResult, PreviewResult } from "./types";

export async function previewAddPick(_userId: string, raw: unknown): Promise<PreviewResult> {
  const parsed = AddPickInput.safeParse(raw);
  if (!parsed.success) return zodErr(parsed.error);
  const url = cleanPickUrl(parsed.data.url);
  if (!url) return err("That isn't an http(s) link.");
  const pick: Omit<Pick, "id"> = {
    kind: parsed.data.kind ?? (youtubeId(url) ? "watch" : "read"),
    title: parsed.data.title,
    by: parsed.data.by ?? null,
    url,
    minutes: parsed.data.minutes ?? null,
    topic: parsed.data.topic ?? "other",
  };
  return {
    ok: true,
    previewText: `Add "${pick.title}" to Watch and read (${pickDetail({ ...pick, id: "" })})`,
    normalizedInput: pick,
    warnings: [],
  };
}

export async function executeAddPick(userId: string, n: Record<string, unknown>): Promise<ExecuteResult> {
  try {
    const pick = n as unknown as Omit<Pick, "id">;
    const { id, existed } = await addPick(userId, pick);
    return {
      ok: true,
      recordId: id,
      recordType: "Pick",
      summary: existed ? `"${pick.title}" was already on Watch and read` : `Added "${pick.title}" to Watch and read`,
    };
  } catch (error) {
    return err2(error instanceof Error ? error.message : "Couldn't add that.");
  }
}
