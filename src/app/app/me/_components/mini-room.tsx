"use client";

// The top of Mini Josh's page: his apartment, and the moment of opening
// something he earned.
//
// One room is live at a time, with the rest of the home standing round it, and
// it follows him: when he walks out, the camera goes along to the next room.
// The switch over it goes to any room or steps back to the whole home, where a
// tap on a room goes in; in a room he isn't in, tapping something he uses calls
// him over. When he's on your plan without you, a bar says so and one tap joins
// him.
//
// A present stands in the room its thing belongs to (and a bar under it says
// what's ready) until it's tapped; then the piece lands with the camera on
// it, and a card says what it is and what it took. Rules:
// src/lib/mini-me-earning.ts.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ComponentProps, type CSSProperties } from "react";
import { SegmentedButtons } from "@/components/ui";
import { showToast } from "@/app/app/_components/app-toast";
import { useBodyScrollLock } from "@/app/app/_components/use-body-scroll-lock";
import { revealOf, type ReadyReward } from "@/lib/mini-me-earning";
import { piecesOf } from "@/lib/mini-me-look";
import { PLACE_WORDS, roomOf } from "@/lib/mini-me-rooms";
import { HOME_ROOMS, STATION_SCENE, isHomeRoom, type Activity, type AnaActivity, type HomeRoom, type Routine, type SceneKey } from "@/lib/mini-me-routine";
import { openMiniRewardAction } from "../actions";
import { MiniMeJoinButton } from "./mini-me-join-button";
import { MiniJoshLive } from "./mini-josh-live";

type Live = ComponentProps<typeof MiniJoshLive>;
type Props = Pick<Live, "mood" | "stage" | "building" | "pieces" | "picture" | "label" | "layout" | "wip"> & {
  routine: Routine;
  /** Ana in their bedroom, whether or not he's home. */
  anaHome: AnaActivity | null;
  ready: ReadyReward[];
  frameStyle: CSSProperties;
};

/** What's on screen: him wherever he goes, one room, or the whole home. */
type Looking = "him" | "home" | HomeRoom;
/** Where he has got to in his round: which step, the room he came from, and what he was called over for. */
type Whereabouts = { index: number; from: SceneKey | null; call: Activity | null };
const AT_START: Whereabouts = { index: 0, from: null, call: null };

/** Short enough that every room fits across a phone. */
const ROOM_TAB: Record<HomeRoom, string> = { living: "Living", loft: "Loft", kitchen: "Kitchen", bedroom: "Bedroom", bath: "Bath" };
const PLACE_TAB: Record<Exclude<SceneKey, HomeRoom>, string> = { office: "Office", car: "Car", park: "Park" };

export function MiniRoom({ routine, anaHome, ready, frameStyle, pieces, ...room }: Props) {
  const router = useRouter();
  const [looking, setLooking] = useState<Looking>("him");
  const [at, setAt] = useState<Whereabouts>(AT_START);
  // A new round (a timer started, the plan moved on) starts him from its first step.
  const round = JSON.stringify(routine.cycle);
  const [lastRound, setLastRound] = useState(round);
  if (round !== lastRound) {
    setLastRound(round);
    setAt(AT_START);
  }
  const step = routine.cycle[at.index] ?? routine.cycle[0]!;
  const his: SceneKey = STATION_SCENE[(at.call ?? step).station];
  const whole = looking === "home";
  // The whole home is seen round the room he's in; round the living room while he's out.
  const scene: SceneKey = whole ? (isHomeRoom(his) ? his : "living") : looking === "him" ? his : looking;
  const here = scene === his;
  const asleep = step.key === "sleeping";
  const alone = routine.alone?.level ?? 0;
  const [pending, startTransition] = useTransition();
  const [opened, setOpened] = useState<ReadyReward | null>(null);
  const [error, setError] = useState<string | null>(null);
  const arriving = useRef<string[]>([]);
  // The one just opened stays in `ready` until the page has caught up.
  const waiting = ready.filter((r) => r.key !== opened?.key);
  const first = waiting[0] ?? null;
  const presentIn = first ? roomOf(revealOf(first).thing) : null;
  const shown = useMemo(() => (presentIn && isHomeRoom(scene) ? [...pieces, "gift_box"] : pieces), [pieces, presentIn, scene]);

  /** Look at a room; the one he's in means going along with him. */
  const look = useCallback((next: Looking) => setLooking(next === his ? "him" : next), [his]);
  /** The view was moved to a room by hand: it stays there when he walks out. */
  const goTo = useCallback((next: HomeRoom, stay = false) => (stay ? setLooking(next) : look(next)), [look]);
  const goHome = useCallback(() => setLooking("home"), []);
  /** Taken hold of, the view stays in the room it's in; given back, it goes along with him again. */
  const onHold = useCallback((held: boolean) => setLooking((now) => (held ? (now === "him" && isHomeRoom(his) ? his : now) : "him")), [his]);
  const [full, setFull] = useState(false);
  useBodyScrollLock(full);
  useEffect(() => {
    if (!full) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [full]);
  const leave = useCallback((index: number) => setAt((now) => ({ index, from: STATION_SCENE[(now.call ?? routine.cycle[now.index] ?? routine.cycle[0]!).station], call: null })), [routine.cycle]);
  const call = useCallback(
    (activity: Activity) => {
      if (!isHomeRoom(his) || asleep) return showToast({ message: asleep ? "He's asleep. Try again in the morning." : `He's ${PLACE_WORDS[his]}. Try when he's home.` });
      setAt((now) => ({ index: now.index, from: his, call: activity }));
      setLooking("him");
    },
    [his, asleep],
  );

  const open = useCallback(() => {
    if (!first || pending) return;
    setError(null);
    arriving.current = piecesOf(revealOf(first).thing);
    // Be in the room it lands in.
    if (arriving.current.length > 0 && presentIn) look(presentIn);
    startTransition(async () => {
      const result = await openMiniRewardAction(first.key);
      if (!result.ok) {
        arriving.current = [];
        setError(result.error);
        return;
      }
      setOpened(first);
      router.refresh();
    });
  }, [first, pending, router, presentIn, look]);

  const thing = opened ? revealOf(opened) : null;

  const tabs: Array<{ value: Looking; label: string }> = [
    ...(isHomeRoom(his) ? [] : [{ value: "him" as const, label: PLACE_TAB[his] }]),
    { value: "home", label: "Home" },
    ...HOME_ROOMS.map((r) => ({ value: r, label: `${presentIn === r ? "🎁 " : ""}${ROOM_TAB[r]}` })),
  ];
  const tab: Looking = looking === "him" && isHomeRoom(his) ? his : looking;
  const line = routine.alone?.line ?? (routine.join ? `${routine.reason}. He started without you.` : null);

  return (
    <div className="space-y-3">
      <SegmentedButtons aria-label="Room" value={tab} onChange={look} options={tabs} data-testid="mini-rooms" />
      <div
        className={full ? "fixed inset-0 z-50 overflow-hidden" : "relative aspect-[1/1] w-full overflow-hidden rounded-2xl border sm:aspect-[16/10]"}
        style={frameStyle}
        data-testid="mini-me-room"
        data-full={full ? "true" : "false"}
      >
        <MiniJoshLive
          {...room}
          pieces={shown}
          cycle={here ? routine.cycle : []}
          scene={scene}
          here={here}
          whole={whole}
          hisRoom={isHomeRoom(his) ? his : null}
          present={presentIn}
          index={here ? at.index : 0}
          from={here ? at.from : null}
          call={here ? at.call : null}
          alone={here ? alone : 0}
          outfit={routine.outfit}
          ana={isHomeRoom(scene) ? anaHome : null}
          onLeave={leave}
          onCall={call}
          onRoom={goTo}
          onHome={goHome}
          onHold={onHold}
          full={full}
          onFull={setFull}
          arriving={arriving}
          onPresent={open}
        />
        {!here && looking !== "home" ? (
          <button
            type="button"
            className="absolute bottom-2.5 left-2.5 max-w-[52%] rounded-full px-3 py-1 text-left text-[0.75rem] font-semibold shadow-sm"
            style={{ background: "#3b3428", color: "#ffffff" }}
            onClick={() => setLooking("him")}
            data-testid="mini-go-to-him"
          >
            He&apos;s {PLACE_WORDS[his]} ›
          </button>
        ) : null}
      </div>

      {line ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-3"
          style={{ background: "var(--bg-page)", borderColor: "var(--border-soft)" }}
          data-testid="mini-alone"
          data-level={alone}
        >
          <p className="min-w-0 flex-1 basis-[12rem] text-[0.875rem] leading-snug" style={{ color: "var(--text)" }}>
            {line}
          </p>
          {routine.join ? (
            <MiniMeJoinButton join={routine.join} variant="ink" />
          ) : null}
        </div>
      ) : null}

      {opened && thing ? (
        <div
          className="flex items-start gap-3 rounded-xl border px-4 py-3"
          style={{ background: "var(--accent-tint)", borderColor: "var(--accent-tint-strong)" }}
          role="status"
          data-testid="mini-reveal"
        >
          <span className="text-[1.875rem] leading-none" aria-hidden>
            {thing.icon}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[1.125rem] font-semibold leading-tight" style={{ color: "var(--text)" }}>
              {thing.name}
            </p>
            <p className="text-[0.875rem]" style={{ color: "var(--text)" }}>
              {thing.blurb}
            </p>
            <p className="text-[0.75rem]" style={{ color: "var(--text-muted)" }} data-testid="mini-reveal-receipt">
              {opened.receipt}.
            </p>
          </div>
          <button type="button" className="btn-ghost shrink-0 text-[0.8125rem]" onClick={() => setOpened(null)} data-testid="mini-reveal-close">
            Close
          </button>
        </div>
      ) : null}

      {first ? (
        <button
          type="button"
          onClick={open}
          disabled={pending}
          className="flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left"
          style={{ background: "var(--bg-page)", borderColor: "var(--accent-tint-strong)" }}
          data-testid="mini-present"
        >
          <span className="text-[1.5rem] leading-none" aria-hidden>
            🎁
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1rem] font-semibold" style={{ color: "var(--text)" }}>
              {first.kind === "gift" ? "A good week left him something" : `${first.title} is ready`}
            </span>
            <span className="block text-[0.75rem]" style={{ color: "var(--text-muted)" }}>
              {first.receipt}
              {waiting.length > 1 ? ` · ${waiting.length - 1} more after this` : ""}
            </span>
          </span>
          <span className="btn-ink shrink-0 text-[0.8125rem]">{pending ? "Opening…" : "Open"}</span>
        </button>
      ) : null}
      {error ? (
        <p className="text-[0.8125rem]" style={{ color: "var(--attention)" }} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
