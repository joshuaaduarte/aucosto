"use client";

// Gets Mini Josh's page ready while you're on Today, so it opens fast: the
// room he's in and he himself come down once Today has settled (kept by the
// browser until the art changes), and the 3D code as soon as you point at or
// touch a link to his page. Nothing on Today waits for either.

import { useEffect } from "react";
import { artUrl } from "@/lib/mini-me-art";

const SETTLED_MS = 4000;

export function WarmMiniJosh({ files }: { files: string[] }) {
  const list = files.join(",");
  useEffect(() => {
    const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const timer = saving
      ? null
      : setTimeout(() => {
          for (const name of list.split(","))
            fetch(artUrl(name), { priority: "low" })
              .then((file) => file.arrayBuffer())
              .catch(() => {});
        }, SETTLED_MS);
    const point = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('a[href="/app/me"]')) import("../me/_components/room-live-scene").catch(() => {});
    };
    document.addEventListener("pointerover", point, { passive: true });
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("pointerover", point);
    };
  }, [list]);
  return null;
}
