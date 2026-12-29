"use client";

// Where the page goes. A page you open from another one stays off screen until
// it's ready, and the old page stays put meanwhile: most are ready in under a
// fifth of a second, and flashing a skeleton first makes React hold the new
// page back for 0.3 s (its rule for anything that has just shown a fallback).
// When a page does take longer, the skeleton steps in here, so a tap never
// looks dead. The first load of the app still streams behind the skeleton.

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { isPausePath } from "@/lib/pause-handoff";
import { PauseCover } from "../pause/pause-cover";
import { PageSkeleton } from "./page-skeleton";
import { NAVIGATION_START, SKELETON_AFTER_MS, leavesPage, type NavigationStart } from "@/lib/page-transition";

/** Give up on a page that never came and show the old one again. */
const GIVE_UP_MS = 8_000;

export function PageStage({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // The page we were on when the wait got long. Once the path changes this no
  // longer matches, so the new page shows in the same paint it arrives in.
  const [slowFrom, setSlowFrom] = useState<string | null>(null);
  const waiting = slowFrom === pathname;
  const pauseApp = useSearchParams().get("app");

  useEffect(() => {
    let slow: ReturnType<typeof setTimeout> | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      clearTimeout(slow);
      clearTimeout(giveUp);
    };
    const onStart = (event: Event) => {
      clear();
      setSlowFrom(null);
      const { url } = (event as CustomEvent<NavigationStart>).detail;
      // Compared with the page on screen: on "back" the address bar has already moved.
      if (!leavesPage(url, new URL(pathname, window.location.origin).href)) return;
      slow = setTimeout(() => setSlowFrom(pathname), SKELETON_AFTER_MS);
      giveUp = setTimeout(() => setSlowFrom(null), GIVE_UP_MS);
    };
    window.addEventListener(NAVIGATION_START, onStart);
    return () => {
      clear();
      window.removeEventListener(NAVIGATION_START, onStart);
    };
  }, [pathname]);

  return (
    <>
      {waiting ? <PageSkeleton /> : null}
      <div className={waiting ? "hidden" : "contents"}>
        <Suspense fallback={isPausePath(pathname) ? <PauseCover app={pauseApp ?? ""} /> : <PageSkeleton />}>{children}</Suspense>
      </div>
    </>
  );
}
