// Mini Josh on the partner's Home page (Josh 2026-12-20: "an accountability
// thing"; he chose to show his phone time): what he's doing right now, his
// mood, and today's minutes on his watched apps. Read-only: no fix buttons
// and no link to his page (partners only reach Finance + Home). Streamed in
// under Suspense so Home never waits on his loader, which reads most tools;
// on any failure the card simply doesn't show.

import Image from "next/image";
import { Card } from "@/components/ui";
import { fmtMinutes, partnerPhoneLine } from "@/lib/mini-me";
import { loadMiniMe } from "@/lib/mini-me-data";
import { MOOD_BACKDROP, moodPicture } from "@/lib/mini-me-look";
import { plainLabel } from "@/lib/mini-me-routine";

const BOX_HEIGHT = "7.5rem";

export function PartnerMiniJoshFallback() {
  return (
    <Card padding="sm" aria-hidden style={{ minHeight: BOX_HEIGHT }}>
      {null}
    </Card>
  );
}

export async function PartnerMiniJosh({ ownerUserId, ownerName }: { ownerUserId: string; ownerName: string }) {
  // Money is left out on purpose: Ana sees the shared money herself.
  const view = await loadMiniMe({ userId: ownerUserId, financeUserId: null, financeVisible: false });
  if (!view) return null;
  // A block's title is his own (it can be a surprise for her): say what he does, not what it's called.
  const doing = view.routine.follows === "plan" ? plainLabel(view.routine.now) : view.routine.now.label;
  const mood = view.focus.building ? "Focused" : view.stageName;
  return (
    <Card padding="sm" className="flex items-stretch gap-3" data-testid="partner-mini-josh">
      <div
        className="relative w-[6.5rem] shrink-0 overflow-hidden rounded-lg"
        style={{ background: MOOD_BACKDROP[view.face], aspectRatio: "302 / 330" }}
      >
        <Image
          src={moodPicture(view.face, view.focus.owned)}
          alt={`Mini ${ownerName}: ${mood}`}
          fill
          sizes="6.5rem"
          className="object-cover"
          style={{ objectPosition: "50% 57%" }}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 leading-snug">
        <p className="text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
          Mini {ownerName} is {mood.toLowerCase()}
        </p>
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }} data-testid="partner-mini-now">
          Right now: {doing.charAt(0).toLowerCase() + doing.slice(1)}
        </p>
        <p className="text-[0.8125rem]" style={{ color: "var(--text-muted)" }} data-testid="partner-mini-phone">
          {partnerPhoneLine(ownerName, view.phoneMood)}
        </p>
        {view.phoneMood?.next ? (
          <p className="text-[0.75rem]" style={{ color: "var(--text-faint)" }}>
            {fmtMinutes(view.phoneMood.next.inMinutes)} more and he&apos;s {view.phoneMood.next.name.toLowerCase()}.
          </p>
        ) : null}
      </div>
    </Card>
  );
}
