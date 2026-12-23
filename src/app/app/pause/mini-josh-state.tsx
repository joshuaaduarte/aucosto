// Mini Josh on the pause and lock screens: his picture for the mood phone
// time has put him in, how long the watched apps have had today, and how many
// more minutes until he drops a step. Streamed in under Suspense so the pause
// itself never waits on his loader (which reads most tools).

import Image from "next/image";
import { MOOD_BACKDROP, moodKey, moodPicture } from "@/lib/mini-me-look";
import { loadMiniMe, type MiniMeContext } from "@/lib/mini-me-data";
import { fmtMinutes } from "@/lib/mini-me";

// A column: a big picture framed on his head and shoulders, then the words.
const BOX = "mx-auto flex w-full max-w-sm flex-col items-center gap-2.5 rounded-2xl border px-3 pb-3.5 pt-3 text-center";

// Beside a task: a small picture with the words next to it, so every button
// (above all "Don't open") fits on the first screen of a phone.
const SIDE = "mx-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border p-3 text-left";

export function MiniJoshStateFallback({ side = false }: { side?: boolean }) {
  return (
    <div
      className={side ? SIDE : BOX}
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)", minHeight: side ? "6.5rem" : "17rem" }}
      aria-hidden
    />
  );
}

export async function MiniJoshState({ ctx, side = false }: { ctx: MiniMeContext; side?: boolean }) {
  const view = await loadMiniMe(ctx);
  if (!view) return null;
  // The phone's mood, not "focus": opening a watched app ends a focus build.
  const mood = moodKey(view.stage);
  const name = view.stageName.toLowerCase();
  const phone = view.phoneMood;
  const usage = phone
    ? `${fmtMinutes(phone.minutes)} on your phone apps today` +
      (phone.topApp && phone.minutes >= 5 ? `, most on ${phone.topApp}` : "")
    : "No phone time arrived yet today";
  const next = phone?.next
    ? `${fmtMinutes(phone.next.inMinutes)} more and he's ${phone.next.name.toLowerCase()}.`
    : phone && view.stage >= 3.75
      ? "He's as low as he goes."
      : null;
  return (
    <div
      className={side ? SIDE : BOX}
      style={{ borderColor: "var(--border-soft)", background: "var(--bg-page)" }}
      data-testid="pause-mini-josh"
    >
      {/* The picture's blank sky is trimmed so his face fills the frame
          (content runs y 105-441 of 498; this shows about 95-365). */}
      <div
        className={`relative overflow-hidden rounded-xl ${side ? "w-[5.5rem] shrink-0" : "w-[11rem]"}`}
        style={{ background: MOOD_BACKDROP[mood], aspectRatio: "302 / 270" }}
        data-testid="pause-mini-picture"
      >
        <Image
          src={moodPicture(mood, view.focus.owned)}
          alt={`Mini Josh, ${name}`}
          fill
          sizes="11rem"
          className="object-cover"
          style={{ objectPosition: "50% 42%" }}
          priority
        />
      </div>
      <div className="min-w-0 leading-snug">
        <p className="text-[1rem] font-semibold" style={{ color: "var(--text)" }} data-testid="pause-mini-mood">
          Mini Josh is {name}
        </p>
        <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-muted)" }} data-testid="pause-mini-usage">
          {usage}
        </p>
        {next ? (
          <p className="mt-0.5 text-[0.8125rem]" style={{ color: "var(--text-faint)" }} data-testid="pause-mini-next">
            {next}
          </p>
        ) : null}
      </div>
    </div>
  );
}
