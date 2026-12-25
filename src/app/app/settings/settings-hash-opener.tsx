"use client";

// Opens the Settings row a link points at: /app/settings#calendars opens the
// Calendars row and scrolls to it. Runs on mount, on hashchange, and on clicks
// of same-page hash links (a client-side navigation uses pushState, which
// fires no hashchange). Rows the iPhone panel renders after it reads the phone
// can appear late, so it watches the page for a few seconds until the target
// shows up. Renders nothing.

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Old anchors whose row was folded into another. */
const FALLBACKS: Record<string, string> = {
  notifications: "phone-notifications",
  "phone-notifications": "notifications",
  "lock-screen-timer": "phone-notifications",
};

/** Old anchors whose controls live on their tool's page now. */
const MOVED: Record<string, string> = {
  places: "/app/places",
  location: "/app/places",
  "phone-apps": "/app/time#phone-app-use",
  "phone-contacts": "/app/rolodex",
};

const WAIT_MS = 4000;

function findTarget(id: string): HTMLElement | null {
  return (
    document.getElementById(id) ??
    (FALLBACKS[id] ? document.getElementById(FALLBACKS[id]!) : null)
  );
}

function reveal(target: HTMLElement) {
  // Open the row itself and any collapsed row around it.
  let node: HTMLElement | null = target;
  while (node) {
    if (node instanceof HTMLDetailsElement) node.open = true;
    node = node.parentElement;
  }
  target.scrollIntoView({ block: "start", behavior: "smooth" });
}

export function SettingsHashOpener() {
  const router = useRouter();
  useEffect(() => {
    let observer: MutationObserver | null = null;
    let timer: number | null = null;

    const stopWaiting = () => {
      observer?.disconnect();
      observer = null;
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };

    const openHash = () => {
      stopWaiting();
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!id) return;
      if (MOVED[id]) {
        router.replace(MOVED[id]);
        return;
      }
      const found = findTarget(id);
      if (found) {
        reveal(found);
        return;
      }
      observer = new MutationObserver(() => {
        const late = findTarget(id);
        if (!late) return;
        stopWaiting();
        reveal(late);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      timer = window.setTimeout(stopWaiting, WAIT_MS);
    };

    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href*='#']");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.pathname !== window.location.pathname || !link.hash) return;
      // Let the navigation update the URL first.
      window.setTimeout(openHash, 0);
    };

    openHash();
    window.addEventListener("hashchange", openHash);
    document.addEventListener("click", onClick);
    return () => {
      stopWaiting();
      window.removeEventListener("hashchange", openHash);
      document.removeEventListener("click", onClick);
    };
  }, [router]);

  return null;
}
