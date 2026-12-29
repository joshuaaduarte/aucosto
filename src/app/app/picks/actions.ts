"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PICK_TITLE_MAX, PICK_TOPIC_KEYS, cleanPickUrl, youtubeId } from "@/lib/better-picks";
import { addPick, setPickState } from "@/lib/services/better-picks";
import { recordPauseAnswer } from "@/lib/services/phone";
import { getViewerContext } from "@/lib/viewer-context";
import { fetchYoutubeTitle } from "@/lib/youtube-title";

type Failed = { ok: false; error: string };

/** Owner only, like the pause screen it feeds. */
async function asOwner<T>(work: (userId: string) => Promise<T>): Promise<T | Failed> {
  const context = await getViewerContext();
  if (!context || context.role === "partner") return { ok: false, error: "Not signed in." };
  try {
    return await work(context.effectiveUserId);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "That didn't save." };
  }
}

function refresh() {
  revalidatePath("/app/picks");
  revalidatePath("/app/pause");
}

const Add = z.object({
  url: z.string().max(2000),
  title: z.string().trim().max(PICK_TITLE_MAX),
  topic: z.enum(PICK_TOPIC_KEYS),
});

export async function addPickAction(input: unknown): Promise<{ ok: true; id: string; existed: boolean } | Failed> {
  const parsed = Add.safeParse(input);
  const url = parsed.success ? cleanPickUrl(parsed.data.url) : null;
  if (!parsed.success || !url) return { ok: false, error: "That doesn't look like a link." };
  return asOwner(async (userId) => {
    const videoId = youtubeId(url);
    const found = videoId ? await fetchYoutubeTitle(videoId) : null;
    const title = (parsed.data.title || found?.title || "").slice(0, PICK_TITLE_MAX);
    if (!title) return { ok: false as const, error: "Give it a name, so you know what it is later." };
    const saved = await addPick(userId, {
      kind: videoId ? "watch" : "read",
      title,
      by: found?.by ?? new URL(url).hostname.replace(/^www\./, ""),
      url,
      minutes: null,
      topic: parsed.data.topic,
    });
    refresh();
    return { ok: true as const, ...saved };
  });
}

const State = z.object({ id: z.string().min(1).max(80), state: z.enum(["open", "finished", "hidden"]) });

export async function setPickStateAction(id: string, state: "open" | "finished" | "hidden"): Promise<{ ok: true } | Failed> {
  const parsed = State.safeParse({ id, state });
  if (!parsed.success) return { ok: false, error: "Unknown pick." };
  return asOwner(async (userId) => {
    await setPickState(userId, parsed.data.id, parsed.data.state);
    refresh();
    return { ok: true as const };
  });
}

/** Taking a pick from the pause counts as leaving the app shut. */
export async function choosePickInsteadAction(app: string, pickId: string): Promise<{ ok: true } | Failed> {
  const parsed = z.object({ app: z.string().trim().min(1).max(60), pickId: z.string().min(1).max(80) }).safeParse({ app, pickId });
  if (!parsed.success) return { ok: false, error: "Unknown pick." };
  return asOwner(async (userId) => {
    await recordPauseAnswer(userId, parsed.data.app, "skip", { pickId: parsed.data.pickId });
    revalidatePath("/app");
    return { ok: true as const };
  });
}
