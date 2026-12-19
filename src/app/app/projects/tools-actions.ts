"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setProjectLinks } from "@/lib/services/project-tools";
import type { ToolKind } from "@/lib/project-tools";
import { resolveActiveUserId } from "@/lib/viewer-context";

export type SaveToolLinksResult =
  | { ok: true }
  | { ok: false; error?: string; errors?: Partial<Record<ToolKind, string>> };

const field = z.string().max(500).optional();
const Input = z.object({
  projectId: z.string().min(1).max(64),
  github: field,
  linear: field,
  vercel: field,
  slack: field,
  notion: field,
});

/** Save a project's tool links (blank clears one). */
export async function saveProjectToolLinksAction(input: unknown): Promise<SaveToolLinksResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Those links didn't look right." };
  const { projectId, ...links } = parsed.data;
  try {
    const userId = await resolveActiveUserId();
    const result = await setProjectLinks(userId, projectId, links);
    if (!result.ok) return { ok: false, errors: result.errors };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the links." };
  }
  revalidatePath("/app");
  revalidatePath(`/app/projects/${projectId}`);
  return { ok: true };
}
