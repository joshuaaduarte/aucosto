"use client";

// The whole apartment at once, taken apart like a doll's house: the loft on
// top, the living room and kitchen side by side, the
// bedroom and bathroom below. Each room is drawn once by the same live-room
// code (same light, same things, him in the one he's in) and kept as a
// picture, so a phone never holds five rooms at a time. Tap one to go in.

import { useEffect, useMemo, useState } from "react";
import { moodModel, roomLight, type MoodKey } from "@/lib/mini-me-look";
import { HOME_ROOMS, STATION_SCENE, type Activity, type AnaActivity, type FitKey, type HomeRoom, type SceneKey } from "@/lib/mini-me-routine";
import { ROOM_NAME } from "@/lib/mini-me-rooms";
import type { Layout } from "@/lib/mini-me-scenes";

type Props = {
  mood: MoodKey;
  stage: number;
  building: boolean;
  piecesFor: (room: HomeRoom) => string[];
  activity: Activity | null;
  his: SceneKey;
  outfit: FitKey;
  ana: AnaActivity | null;
  alone: 0 | 1 | 2;
  layout: Layout;
  present: HomeRoom | null;
  onPick: (room: HomeRoom) => void;
};

/** Middle of each room's picture, as shares of the frame. */
const SPOTS: Record<HomeRoom, [left: number, top: number]> = {
  loft: [50, 19],
  living: [25, 43],
  kitchen: [75, 43],
  bedroom: [25, 78],
  bath: [75, 78],
};
const ORDER: HomeRoom[] = ["loft", "living", "kitchen", "bedroom", "bath"];
/** Share of the frame's width one picture takes. */
/** The loft's name sits higher, clear of the rooms below. */
const LABEL_DROP: Record<HomeRoom, number> = { loft: 8, living: 15, kitchen: 15, bedroom: 15, bath: 15 };
const WIDE = 48;
const PIXELS = 420;

/** Pictures already drawn this visit, by everything that changes how a room looks. */
const drawn = new Map<string, string>();

export function HomeMap({ mood, stage, building, piecesFor, activity, his, outfit, ana, alone, layout, present, onPick }: Props) {
  const wanted = useMemo(
    () =>
      ORDER.map((room) => {
        const here = room === his && activity !== null && STATION_SCENE[activity.station] === room;
        return {
          room,
          here,
          pieces: piecesFor(room),
          activity: here ? activity : null,
          look: here ? { mood, outfit, alone } : null,
          ana: room === "bedroom" ? ana : null,
          layout,
          stage,
          building,
        };
      }),
    [mood, stage, building, piecesFor, activity, his, outfit, ana, alone, layout],
  );
  const key = JSON.stringify(wanted);
  const [pictures, setPictures] = useState<Partial<Record<HomeRoom, string>>>({});

  useEffect(() => {
    let stop = false;
    const rooms = JSON.parse(key) as typeof wanted;
    const hour = new Date().getHours();
    const canvas = document.createElement("canvas");
    void (async () => {
      const { buildLiveRoom } = await import("./room-live-scene");
      for (const { room, here, pieces, activity: doing, look, ana: her, layout: at, stage: mark, building: busy } of rooms) {
        if (stop) return;
        const id = JSON.stringify([room, pieces, doing, look, her, at, mark, busy, hour]);
        let url = drawn.get(id);
        if (!url) {
          const asleep = doing?.key === "sleeping";
          const live = await buildLiveRoom(canvas, PIXELS, PIXELS, {
            sceneUrl: `/mini-me/${room}.glb`,
            scene: room,
            outfit: look?.outfit ?? "everyday",
            joshUrl: asleep ? "/mini-me/josh-sleep.glb" : moodModel(look?.mood ?? "bright"),
            pieces,
            light: roomLight(mark, hour, busy),
            motion: false,
            cycle: doing ? [doing] : [],
            here,
            alone: look?.alone ?? 0,
            ana: her,
            anaUrl: her === "sleeping" ? "/mini-me/ana-sleep.glb" : her ? "/mini-me/ana.glb" : null,
            layout: at,
          });
          live.setZoom(0, true);
          live.frame(0);
          url = live.cutout();
          live.dispose();
          drawn.set(id, url);
        }
        const done = url;
        if (!stop) setPictures((now) => ({ ...now, [room]: done }));
      }
    })().catch((error) => console.error("[mini-me] whole home failed", error));
    return () => {
      stop = true;
    };
  }, [key]);

  const [top, bottom] = roomLight(stage, new Date().getHours(), building).backdrop;
  return (
    <div className="absolute inset-0" style={{ background: `linear-gradient(${top}, ${bottom})` }} data-testid="mini-home-map" data-ready={HOME_ROOMS.every((r) => pictures[r]) ? "true" : "false"}>
      <div className="absolute left-1/2 top-0 aspect-square h-full -translate-x-1/2">
        {ORDER.map((room) => {
          const [left, y] = SPOTS[room];
          const url = pictures[room];
          return (
            <button
              key={room}
              type="button"
              className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 transition-opacity duration-500"
              // The picture's corners are empty: only the room itself takes the tap.
              style={{ left: `${left}%`, top: `${y}%`, width: `${WIDE}%`, opacity: url ? 1 : 0, clipPath: "polygon(50% 0, 100% 14%, 100% 78%, 50% 100%, 0 78%, 0 14%)" }}
              onClick={() => onPick(room)}
              aria-label={`${ROOM_NAME[room]}${his === room ? ", he's here" : ""}${present === room ? ", a present is waiting" : ""}`}
              data-testid={`mini-home-${room}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser a moment ago */}
              {url ? <img src={url} alt="" className="pointer-events-none h-full w-full" /> : null}
            </button>
          );
        })}
        {ORDER.map((room) => {
          const [left, y] = SPOTS[room];
          return (
            <span
              key={room}
              className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold shadow-sm"
              style={{ left: `${left}%`, top: `${y + LABEL_DROP[room]}%`, background: his === room ? "#3b3428" : "rgba(255,255,255,0.9)", color: his === room ? "#ffffff" : "#3b3428" }}
              aria-hidden
            >
              {present === room ? "🎁 " : ""}
              {ROOM_NAME[room]}
            </span>
          );
        })}
      </div>
    </div>
  );
}
