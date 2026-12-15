// The narrow key the Mac Screen Time sync uses (src/lib/screen-time-key.ts).
// Owner only. Opened on the Mac during setup: one Copy button.

import { redirect } from "next/navigation";
import { getViewerContext } from "@/lib/viewer-context";
import { screenTimeKey } from "@/lib/screen-time-key";
import { resolveOwnerUserId } from "@/lib/owner";
import { CopyKeyButton } from "./copy-key-button";

export const dynamic = "force-dynamic";

export default async function MacKeyPage() {
  const context = await getViewerContext();
  if (!context) redirect("/login");
  if (context.role === "partner" || context.isDemoMode) redirect("/app/time");
  // Same owner the API resolves the key against.
  const ownerId = await resolveOwnerUserId();
  if (!ownerId || ownerId !== context.ownerUserId) redirect("/app/time");
  const secret = process.env.AUTH_SECRET ?? "";
  const key = secret ? screenTimeKey(ownerId, secret) : null;
  return (
    <main className="mx-auto max-w-md space-y-4 py-10">
      <h1 className="text-xl font-semibold">Connect your Mac</h1>
      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
        Press Copy. Your Mac picks the key up from the clipboard and starts sending your iPhone&apos;s
        Screen Time minutes. This key only works for that.
      </p>
      {key ? <CopyKeyButton value={key} /> : <p className="text-sm">The server has no AUTH_SECRET set.</p>}
    </main>
  );
}
