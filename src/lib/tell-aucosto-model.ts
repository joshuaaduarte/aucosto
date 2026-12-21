// The one network call behind "Tell Aucosto": send the note and a little
// context to Claude, get back entries in the shape TellReplySchema defines.
// Off (and hidden in the "+" sheet) until ANTHROPIC_API_KEY is set.
// TELL_AUCOSTO_MODEL swaps the model (defaults to Claude Fable 5.2).

import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { buildTellMessage, TELL_SYSTEM_PROMPT, TellReplySchema, type TellContext, type TellReply } from "@/lib/tell-aucosto";

const DEFAULT_MODEL = "claude-fable-5-2";

export function tellAucostoEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // 45 s is plenty for a short note; the SDK retries twice on its own.
  client ??= new Anthropic({ timeout: 45_000 });
  return client;
}

export type TellModelResult = { ok: true; reply: TellReply } | { ok: false; error: string };

export async function readTellNote(text: string, ctx: TellContext): Promise<TellModelResult> {
  if (!tellAucostoEnabled()) return { ok: false, error: "Tell Aucosto isn't switched on yet." };
  try {
    const response = await getClient().beta.messages.parse({
      model: process.env.TELL_AUCOSTO_MODEL || DEFAULT_MODEL,
      max_tokens: 8000,
      // A short note needs little thinking; keeps the card fast.
      output_config: { effort: "low", format: betaZodOutputFormat(TellReplySchema) },
      // If the model declines, the API re-runs on a fallback it picks.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: TELL_SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildTellMessage(text, ctx) }],
    });
    if (response.stop_reason === "refusal") return { ok: false, error: "Claude couldn't read that one. Try other words." };
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return { ok: false, error: "That was too much at once. Try a shorter note." };
    }
    return { ok: true, reply: response.parsed_output };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      console.error("[tell-aucosto] bad ANTHROPIC_API_KEY");
      return { ok: false, error: "The Claude key isn't working. Check ANTHROPIC_API_KEY in Vercel." };
    }
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: "Claude is busy. Try again in a minute." };
    if (error instanceof Anthropic.APIError) {
      console.error("[tell-aucosto] API error", error.status, error.message);
      return { ok: false, error: "Couldn't reach Claude. Try again." };
    }
    console.error("[tell-aucosto] failed", error);
    return { ok: false, error: "Couldn't reach Claude. Try again." };
  }
}
