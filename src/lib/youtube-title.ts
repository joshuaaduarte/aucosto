import "server-only";

/** A public video's title and channel from YouTube's own lookup; null when it can't say. */
export async function fetchYoutubeTitle(videoId: string): Promise<{ title: string; by: string | null } | null> {
  try {
    const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${watch}`, {
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { title?: unknown; author_name?: unknown };
    if (typeof body.title !== "string" || !body.title.trim()) return null;
    return { title: body.title.trim(), by: typeof body.author_name === "string" ? body.author_name : null };
  } catch {
    return null;
  }
}
