// Mini Josh on the pause and lock screens: his face for the mood phone time
// has put him in (busy building while a focus timer runs), and how many more
// minutes until he drops a step. Both stream in under Suspense from one load,
// so the screen never waits on his loader (which reads most tools).

import Image from "next/image";
import { MOOD_BACKDROP, moodKey, moodPicture } from "@/lib/mini-me-look";
import { loadMiniMe, type MiniMeContext } from "@/lib/mini-me-data";
import { fmtMinutes } from "@/lib/mini-me";

export type MiniLoad = ReturnType<typeof loadMiniMe>;

/** Start the load once; a failure just leaves him out. */
export function startMiniJosh(ctx: MiniMeContext): MiniLoad {
  return loadMiniMe(ctx).catch((error) => {
    console.error("pause: Mini Josh failed", error);
    return null;
  });
}

export function MiniJoshFaceFallback() {
  return <div className="h-full w-full" style={{ background: MOOD_BACKDROP.good }} aria-hidden />;
}

export async function MiniJoshFace({ load, focus = false }: { load: MiniLoad; focus?: boolean }) {
  const view = await load;
  if (!view) return <MiniJoshFaceFallback />;
  const mood = moodKey(view.stage, focus);
  return (
    <div className="relative h-full w-full" style={{ background: MOOD_BACKDROP[mood] }} data-testid="pause-mini-josh">
      {/* Zoomed to his face: it sits around 38% down the tall picture. */}
      <Image
        src={moodPicture(mood, view.focus.owned)}
        alt={focus ? "Mini Josh, busy building" : `Mini Josh, ${view.stageName.toLowerCase()}`}
        fill
        sizes="9rem"
        className="object-cover"
        style={{ objectPosition: "50% 36%" }}
        priority
      />
    </div>
  );
}

/** "Mini Josh is good. 12m more and he's drifting." */
export async function MiniJoshLine({ load }: { load: MiniLoad }) {
  const view = await load;
  if (!view) return null;
  const next = view.phoneMood?.next;
  const then = next
    ? `${fmtMinutes(next.inMinutes)} more and he's ${next.name.toLowerCase()}.`
    : view.stage >= 3.75
      ? "He's as low as he goes."
      : "";
  return (
    <span data-testid="pause-mini-next">
      Mini Josh is {view.stageName.toLowerCase()}. {then}
    </span>
  );
}
